from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
import pymupdf
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import engine
from app.main import app
from app.services.prescription_ocr import (
    ExtractedCandidate,
    OCRLine,
    extract_medicine_candidates,
    match_candidates_against_db,
)


def _render_prescription_png(lines: list[str]) -> bytes:
    img = Image.new("RGB", (1400, 650), color="white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=36)
    y = 50
    for line in lines:
        draw.text((60, y), line, fill="black", font=font)
        y += 75
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _render_prescription_pdf(lines: list[str]) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    y = 72
    for line in lines:
        page.insert_text((50, y), line, fontsize=16)
        y += 28
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def test_prescription_upload_validation_and_size_limit(monkeypatch) -> None:
    with TestClient(app) as client:
        # Empty file -> 400
        res_empty = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("empty.png", b"", "image/png")},
        )
        assert res_empty.status_code == 400

        # Unsupported extension -> 400
        res_ext = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("notes.txt", b"Tab. Dolo 650", "text/plain")},
        )
        assert res_ext.status_code == 400

        # Corrupted PNG -> 400
        res_bad_img = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("corrupt.png", b"not-a-real-png-payload", "image/png")},
        )
        assert res_bad_img.status_code == 400

        # Invalid PDF header -> 400
        res_bad_pdf = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("fake.pdf", b"not-a-pdf", "application/pdf")},
        )
        assert res_bad_pdf.status_code == 400

        # Size limit enforcement -> 413
        settings = get_settings()
        monkeypatch.setattr(settings, "MAX_OCR_IMAGE_BYTES", 100)
        res_large = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("large.png", b"x" * 200, "image/png")},
        )
        assert res_large.status_code == 413


def test_candidate_extraction_and_uncertain_ocr_guard() -> None:
    lines = [
        OCRLine(text="Dr. Sharma Clinic", confidence=92.0),
        OCRLine(text="Patient Name: R. Kumar", confidence=90.0),
        OCRLine(text="Rx", confidence=95.0),
        OCRLine(text="1. Tab. Dolo 650 1-0-1 x 5 days", confidence=45.0),
        OCRLine(text="2. Cap. Augmentin 625 Duo 1-0-1 after food", confidence=88.0),
    ]
    candidates = extract_medicine_candidates(lines)
    names = [c.extracted_name for c in candidates]
    assert "Dolo 650" in names
    assert "Augmentin 625 Duo" in names
    assert all("Dr." not in n and "Patient" not in n for n in names)

    # Low OCR confidence must NEVER be classified as high_confidence
    with Session(engine) as session:
        low_conf_cand = ExtractedCandidate(
            candidate_id="c-low",
            raw_line="1. Tab. Dolo 650",
            extracted_name="Dolo 650",
            ocr_confidence=42.0,
            extraction_reason="Detected dosage-form cue",
        )
        outcomes = match_candidates_against_db(session, [low_conf_cand], manual_override=False)
        assert len(outcomes) == 1
        assert outcomes[0].needs_review is True
        assert outcomes[0].confidence_status == "needs_review"
        assert outcomes[0].review_reason is not None and "Low OCR confidence" in outcomes[0].review_reason


def test_prescription_image_ocr_and_postgresql_matching() -> None:
    png_bytes = _render_prescription_png(
        [
            "Rx",
            "1. Tab. Dolo 650 1-0-1 x 5 days",
            "2. Tab. Augmentin 625 Duo BD",
            "3. Tab. ZyxNonExistentMed 999mg OD",
        ]
    )

    with TestClient(app) as client:
        res = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("rx.png", png_bytes, "image/png")},
        )
        assert res.status_code == 200
        payload = res.json()
        assert payload["content_type"] == "image/png"
        assert payload["page_count"] == 1
        assert "Dolo" in payload["extracted_text"]
        assert len(payload["matched_medicines"]) >= 1
        assert any("dolo 650" in m["medicine"]["brand_name"].lower() for m in payload["matched_medicines"])
        assert len(payload["unmatched_names"]) >= 1


def test_prescription_pdf_ocr_and_manual_rematch() -> None:
    pdf_bytes = _render_prescription_pdf(
        [
            "Dr. Mehta Care Clinic",
            "Rx",
            "1. Tab. Dolo 650 1-0-1",
            "2. Tab. Augmentin 625 Duo 1-0-1",
        ]
    )

    with TestClient(app) as client:
        res = client.post(
            "/api/v1/prescriptions/upload",
            files={"file": ("rx.pdf", pdf_bytes, "application/pdf")},
        )
        assert res.status_code == 200
        payload = res.json()
        assert payload["content_type"] == "application/pdf"
        assert payload["page_count"] == 1
        assert "Dolo" in payload["extracted_text"]
        assert len(payload["matched_medicines"]) >= 1

        # Re-match user-corrected names
        rematch_res = client.post(
            "/api/v1/prescriptions/match",
            json={"names": ["Dolo 650 Tablet", "NonExistentFakeDrug 999mg"]},
        )
        assert rematch_res.status_code == 200
        rematch = rematch_res.json()
        assert len(rematch["matched_medicines"]) >= 1
        assert any("dolo 650" in m["medicine"]["brand_name"].lower() for m in rematch["matched_medicines"])
        assert len(rematch["unmatched_names"]) == 1
        assert rematch["unmatched_names"][0]["extracted_name"] == "NonExistentFakeDrug 999mg"


def test_prescription_ocr_pixel_limit_and_rate_limit(monkeypatch) -> None:
    """Enforce decompression pixel limits and IP rate limiting on OCR endpoints."""
    from app.core.rate_limit import OCR_UPLOAD_IP_MAX_ATTEMPTS, reset_rate_limits
    from app.services import prescription_ocr

    reset_rate_limits()
    try:
        tiny_png = _render_prescription_png(["Rx", "1. Tab. Dolo 650"])
        with TestClient(app) as client:
            monkeypatch.setattr(prescription_ocr, "MAX_OCR_IMAGE_PIXELS", 100)
            over_pixels = client.post(
                "/api/v1/prescriptions/upload",
                files={"file": ("huge.png", tiny_png, "image/png")},
            )
            assert over_pixels.status_code == 413

            monkeypatch.setattr(prescription_ocr, "MAX_OCR_IMAGE_PIXELS", 25_000_000)
            reset_rate_limits()
            for _ in range(OCR_UPLOAD_IP_MAX_ATTEMPTS):
                r = client.post(
                    "/api/v1/prescriptions/upload",
                    files={"file": ("empty.png", b"", "image/png")},
                )
                assert r.status_code == 400

            throttled = client.post(
                "/api/v1/prescriptions/upload",
                files={"file": ("empty.png", b"", "image/png")},
            )
            assert throttled.status_code == 429
            assert "retry-after" in {k.lower(): v for k, v in throttled.headers.items()}

            # Bounded OCR concurrency returns 503 cleanly when single worker slot is busy
            reset_rate_limits()
            monkeypatch.setattr(prescription_ocr, "OCR_CONCURRENCY_TIMEOUT_SECONDS", 0.05)
            acquired = prescription_ocr._ocr_semaphore.acquire(blocking=False)
            assert acquired is True
            try:
                busy = client.post(
                    "/api/v1/prescriptions/upload",
                    files={"file": ("rx.png", tiny_png, "image/png")},
                )
                assert busy.status_code == 503
            finally:
                prescription_ocr._ocr_semaphore.release()
    finally:
        reset_rate_limits()
