from __future__ import annotations

from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
import re
import shutil
import threading
from typing import Iterable

from PIL import Image, ImageFilter, ImageOps, UnidentifiedImageError
import pytesseract
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.medicine import Ingredient, Medicine, MedicineIngredient
from app.utils.normalization import normalize_ingredient_name, normalize_text

ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"}
ALLOWED_PDF_EXTENSIONS = {".pdf"}
ALLOWED_EXTENSIONS = ALLOWED_IMAGE_EXTENSIONS | ALLOWED_PDF_EXTENSIONS

ALLOWED_IMAGE_CONTENT_TYPES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/tiff",
    "image/bmp",
    "image/x-ms-bmp",
}
ALLOWED_PDF_CONTENT_TYPES = {"application/pdf", "application/x-pdf"}

MAX_PDF_PAGES = 10
MAX_OCR_IMAGE_PIXELS = 25_000_000
OCR_CONFIDENCE_THRESHOLD = 65.0
OCR_MAX_CONCURRENT_JOBS = 1
OCR_CONCURRENCY_TIMEOUT_SECONDS = 15.0

_ocr_semaphore = threading.BoundedSemaphore(OCR_MAX_CONCURRENT_JOBS)

NON_MEDICINE_LINE_RE = re.compile(
    r"^\s*(?:"
    r"dr\.?\s+|doctor\b|patient\b|name\s*:|age\s*[:/]|sex\s*[:/]|gender\s*[:/]|"
    r"date\s*:|reg\.?\s*no|uhid\b|opd\b|ipd\b|mrn\b|phone\b|mob\.?\b|tel\b|"
    r"address\b|clinic\b|hospital\b|medical\s+centre|pharmacy\b|diagnostics?\b|"
    r"diagnosis\b|c/o\b|k/c/o\b|o/e\b|vitals?\b|bp\s*[:=]|pulse\b|temp\b|spo2\b|"
    r"weight\b|height\b|advice\b|follow[\s-]*up|signature\b|sign\b|valid\s+for|"
    r"page\s+\d+|rx\s*$|instructions?\b|notes?\b|refill\b"
    r")",
    re.IGNORECASE,
)

LEADING_NOISE_RE = re.compile(
    r"^\s*(?:\(?\d{1,2}\)?[\.\)\-:]\s*|[-•*]+\s*)?(?:rx\b[:.\-]?\s*)?",
    re.IGNORECASE,
)

LEADING_FORM_PREFIX_RE = re.compile(
    r"^\s*(?:tab\.?|tablets?|cap\.?|capsules?|syp\.?|syrup|inj\.?|injection|"
    r"susp\.?|suspension|drops?|oint\.?|ointment|gel|cream|lotion|inh\.?|inhaler|"
    r"rotacap|respules?|powder|sachet|patch)\b[\s.:/-]*",
    re.IGNORECASE,
)

TRAILING_DOSAGE_INSTRUCTION_RE = re.compile(
    r"\s+(?:"
    r"\d+\s*[-–]\s*\d+\s*[-–]\s*\d+(?:\s*[-–]\s*\d+)?"
    r"|(?:od|bd|b\.d\.|tds|t\.d\.s\.|tid|t\.i\.d\.|qid|q\.i\.d\.|hs|h\.s\.|sos|stat|prn|ac|pc)"
    r"|(?:once|twice|thrice)\s+(?:a\s+)?day"
    r"|(?:every\s+\d+\s+hours?)"
    r"|(?:x\s*\d+\s*(?:days?|weeks?|months?|d|w|m)?)"
    r"|(?:for\s+\d+\s*(?:days?|weeks?|months?))"
    r"|(?:after|before)\s+(?:food|meals?|breakfast|lunch|dinner)"
    r"|(?:at\s+(?:bedtime|night|morning))"
    r"|(?:with\s+(?:warm\s+)?water)"
    r")\b.*$",
    re.IGNORECASE,
)

DOSAGE_FORM_WORDS_RE = re.compile(
    r"\b(?:tab(?:let)?s?|cap(?:sule)?s?|syrup|suspension|injection|cream|ointment|gel|drops?|inhaler|rotacap|respules?)\b",
    re.IGNORECASE,
)

STRENGTH_TOKEN_RE = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|gm|gms|ml|iu|%|w/w|w/v)\b",
    re.IGNORECASE,
)

NUMERIC_STRENGTH_HINT_RE = re.compile(r"\b(?:1000|875|650|625|500|400|375|325|250|200|150|125|100|75|50|40|25|20|10|5)\b")
PURE_DATE_OR_NUMBER_RE = re.compile(r"^[\d\s/.\-:]+$")


class PrescriptionValidationError(Exception):
    """Raised when an uploaded prescription fails validation or size limits."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def status_code_for_pixel_limit() -> int:
    """HTTP status returned when image dimensions exceed safe decompression thresholds."""
    return 413


class OCRServiceUnavailableError(Exception):
    """Raised when Tesseract or PDF rendering backend is missing or fails."""


@dataclass(frozen=True)
class OCRLine:
    text: str
    confidence: float | None


@dataclass(frozen=True)
class ExtractedCandidate:
    candidate_id: str
    raw_line: str
    extracted_name: str
    ocr_confidence: float | None
    extraction_reason: str


@dataclass
class CandidateMatchOutcome:
    candidate: ExtractedCandidate
    confidence_status: str  # "high_confidence" | "needs_review" | "unmatched"
    needs_review: bool
    review_reason: str | None
    matched_medicines: list[Medicine] = field(default_factory=list)


@dataclass
class OCRPrescriptionResult:
    filename: str
    content_type: str
    file_size_bytes: int
    page_count: int
    extracted_text: str
    outcomes: list[CandidateMatchOutcome] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def resolve_tesseract_cmd() -> str:
    """Resolve the Tesseract executable path from settings or standard system locations."""
    settings = get_settings()
    candidates = [
        settings.TESSERACT_CMD,
        "/opt/homebrew/bin/tesseract",
        "/usr/local/bin/tesseract",
        "/usr/bin/tesseract",
    ]
    for candidate in candidates:
        if not candidate:
            continue
        found = shutil.which(candidate)
        if found:
            return found
        if Path(candidate).is_file():
            return candidate
    raise OCRServiceUnavailableError(
        "Tesseract OCR executable was not found. Configure TESSERACT_CMD in backend/.env."
    )


def validate_prescription_bytes(
    *,
    filename: str,
    content_type: str | None,
    payload: bytes,
) -> tuple[str, str]:
    """
    Validate file extension, MIME type, byte size, and actual file signature/decodeability.
    Returns (kind: 'image' | 'pdf', normalized_content_type).
    """
    settings = get_settings()
    if not payload:
        raise PrescriptionValidationError("Uploaded prescription file is empty.", status_code=400)

    if len(payload) > settings.MAX_OCR_IMAGE_BYTES:
        max_mb = settings.MAX_OCR_IMAGE_BYTES / (1024 * 1024)
        raise PrescriptionValidationError(
            f"Prescription file exceeds maximum allowed size of {max_mb:.1f} MB.",
            status_code=413,
        )

    ext = Path(filename or "").suffix.lower()
    mime = (content_type or "").split(";")[0].strip().lower()

    if ext and ext not in ALLOWED_EXTENSIONS:
        raise PrescriptionValidationError(
            "Unsupported file type. Upload a PNG, JPG, WEBP, TIFF, BMP image or PDF document.",
            status_code=400,
        )

    is_pdf = ext in ALLOWED_PDF_EXTENSIONS or mime in ALLOWED_PDF_CONTENT_TYPES or payload.startswith(b"%PDF-")
    if is_pdf:
        if not payload.lstrip().startswith(b"%PDF-"):
            raise PrescriptionValidationError("Uploaded file is not a valid PDF document.", status_code=400)
        return "pdf", "application/pdf"

    if mime and mime not in ALLOWED_IMAGE_CONTENT_TYPES and mime != "application/octet-stream":
        raise PrescriptionValidationError(
            f"Unsupported content type '{mime}'. Upload an image (PNG/JPG/WEBP/TIFF/BMP) or PDF.",
            status_code=400,
        )

    try:
        with Image.open(BytesIO(payload)) as img:
            width, height = img.size
            if width * height > MAX_OCR_IMAGE_PIXELS:
                raise PrescriptionValidationError(
                    "Uploaded image dimensions exceed safe processing limits.",
                    status_code=status_code_for_pixel_limit(),
                )
            img.verify()
        with Image.open(BytesIO(payload)) as img_check:
            width_check, height_check = img_check.size
            if width_check * height_check > MAX_OCR_IMAGE_PIXELS:
                raise PrescriptionValidationError(
                    "Uploaded image dimensions exceed safe processing limits.",
                    status_code=status_code_for_pixel_limit(),
                )
            img_check.load()
            fmt = (img_check.format or "PNG").lower()
    except Image.DecompressionBombError as exc:
        raise PrescriptionValidationError(
            "Uploaded image dimensions exceed safe processing limits.",
            status_code=status_code_for_pixel_limit(),
        ) from exc
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise PrescriptionValidationError("Uploaded file is not a readable or valid image.", status_code=400) from exc

    return "image", mime if mime in ALLOWED_IMAGE_CONTENT_TYPES else f"image/{fmt}"


def _preprocess_image_for_ocr(image: Image.Image) -> Image.Image:
    """Apply lightweight deterministic preprocessing to improve Tesseract accuracy."""
    oriented = ImageOps.exif_transpose(image)
    gray = oriented.convert("L")
    if oriented is not image:
        oriented.close()
    try:
        width, height = gray.size
        if min(width, height) > 0 and max(width, height) < 1200:
            scale = min(2.0, 1200.0 / float(max(width, height)))
            resized = gray.resize((max(1, int(width * scale)), max(1, int(height * scale))), Image.Resampling.LANCZOS)
            gray.close()
            gray = resized
        contrasted = ImageOps.autocontrast(gray, cutoff=1)
        try:
            return contrasted.filter(ImageFilter.SHARPEN)
        finally:
            contrasted.close()
    finally:
        gray.close()


def _ocr_pil_image(image: Image.Image, tesseract_cmd: str) -> list[OCRLine]:
    """Run Tesseract OCR on a PIL Image and return lines paired with mean word confidence."""
    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
    processed = _preprocess_image_for_ocr(image)
    try:
        data = pytesseract.image_to_data(processed, config="--psm 6", output_type=pytesseract.Output.DICT)
        grouped: dict[tuple[int, int, int], list[tuple[str, float | None]]] = {}
        n_boxes = len(data.get("text", []))
        for idx in range(n_boxes):
            word = (data["text"][idx] or "").strip()
            if not word:
                continue
            raw_conf = data["conf"][idx]
            try:
                conf_val = float(raw_conf)
            except (TypeError, ValueError):
                conf_val = -1.0
            key = (
                int(data["block_num"][idx]),
                int(data["par_num"][idx]),
                int(data["line_num"][idx]),
            )
            grouped.setdefault(key, []).append((word, conf_val if conf_val >= 0 else None))

        lines: list[OCRLine] = []
        for key in sorted(grouped.keys()):
            tokens = grouped[key]
            text = " ".join(tok for tok, _ in tokens).strip()
            if not text:
                continue
            confs = [c for _, c in tokens if c is not None]
            mean_conf = round(sum(confs) / len(confs), 1) if confs else None
            lines.append(OCRLine(text=text, confidence=mean_conf))

        if not lines:
            fallback_text = pytesseract.image_to_string(processed, config="--psm 6")
            for raw_line in fallback_text.splitlines():
                cleaned = " ".join(raw_line.split())
                if cleaned:
                    lines.append(OCRLine(text=cleaned, confidence=None))

        return lines
    finally:
        processed.close()


def _ocr_pdf_stream(payload: bytes, tesseract_cmd: str) -> tuple[int, list[OCRLine]]:
    """Render and OCR PDF pages sequentially in memory to cap peak RAM on 512 MB hosts."""
    try:
        import pymupdf  # type: ignore[import-untyped]
    except ImportError as exc:  # pragma: no cover - environment safeguard
        raise OCRServiceUnavailableError("PyMuPDF is required to process PDF prescriptions.") from exc

    try:
        doc = pymupdf.open(stream=payload, filetype="pdf")
    except Exception as exc:
        raise PrescriptionValidationError("Unable to open uploaded PDF document.", status_code=400) from exc

    all_lines: list[OCRLine] = []
    try:
        page_count = doc.page_count
        if page_count == 0:
            raise PrescriptionValidationError("Uploaded PDF document has zero pages.", status_code=400)
        if page_count > MAX_PDF_PAGES:
            raise PrescriptionValidationError(
                f"PDF exceeds maximum supported page count ({MAX_PDF_PAGES} pages).",
                status_code=400,
            )

        scale = 220 / 72
        matrix = pymupdf.Matrix(scale, scale)
        # Validate page dimensions up front before invoking OCR on any page.
        for page in doc:
            rect = page.rect
            est_pixels = (rect.width * scale) * (rect.height * scale)
            if est_pixels > MAX_OCR_IMAGE_PIXELS:
                raise PrescriptionValidationError(
                    "PDF page dimensions exceed safe rendering limits.",
                    status_code=413,
                )

        for page in doc:
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            png_bytes = pix.tobytes("png")
            del pix
            with Image.open(BytesIO(png_bytes)) as page_img:
                all_lines.extend(_ocr_pil_image(page_img, tesseract_cmd))
            del png_bytes
    finally:
        doc.close()

    return page_count, all_lines


def run_ocr_on_upload(
    *,
    filename: str,
    content_type: str | None,
    payload: bytes,
) -> tuple[str, str, int, list[OCRLine]]:
    """Validate and extract OCR lines from an uploaded prescription image or PDF."""
    kind, resolved_mime = validate_prescription_bytes(
        filename=filename,
        content_type=content_type,
        payload=payload,
    )
    tesseract_cmd = resolve_tesseract_cmd()

    acquired = _ocr_semaphore.acquire(timeout=OCR_CONCURRENCY_TIMEOUT_SECONDS)
    if not acquired:
        raise OCRServiceUnavailableError(
            "OCR scanner is currently busy processing another prescription. Please retry in a few seconds."
        )

    try:
        if kind == "pdf":
            page_count, all_lines = _ocr_pdf_stream(payload, tesseract_cmd)
            return kind, resolved_mime, page_count, all_lines

        with Image.open(BytesIO(payload)) as img:
            all_lines = _ocr_pil_image(img, tesseract_cmd)
        return kind, resolved_mime, 1, all_lines
    finally:
        _ocr_semaphore.release()


def _clean_candidate_line(raw_line: str) -> tuple[str, str] | None:
    """Clean a single OCR line into a likely medicine name and extraction reason, or None if noise."""
    line = " ".join(raw_line.split())
    if len(line) < 3 or PURE_DATE_OR_NUMBER_RE.match(line):
        return None
    if NON_MEDICINE_LINE_RE.match(line):
        return None

    has_form_prefix = bool(LEADING_FORM_PREFIX_RE.match(LEADING_NOISE_RE.sub("", line)))
    has_strength = bool(STRENGTH_TOKEN_RE.search(line))
    has_form_word = bool(DOSAGE_FORM_WORDS_RE.search(line))
    has_numeric_hint = bool(NUMERIC_STRENGTH_HINT_RE.search(line))
    has_rx_or_index = bool(re.match(r"^\s*(?:\(?\d{1,2}\)?[\.\)\-:]\s+|rx\b)", line, re.IGNORECASE))

    if not (has_form_prefix or has_strength or has_form_word or has_rx_or_index or has_numeric_hint):
        return None

    cleaned = LEADING_NOISE_RE.sub("", line)
    cleaned = LEADING_FORM_PREFIX_RE.sub("", cleaned)

    # Iteratively strip trailing frequency/duration/instruction clauses
    previous = None
    while previous != cleaned:
        previous = cleaned
        cleaned = TRAILING_DOSAGE_INSTRUCTION_RE.sub("", cleaned).strip(" ,;:-")

    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" ,;:-.")
    if len(cleaned) < 2 or PURE_DATE_OR_NUMBER_RE.match(cleaned):
        return None

    if len(cleaned.split()) > 8:
        return None

    reasons: list[str] = []
    if has_form_prefix or has_form_word:
        reasons.append("dosage-form cue")
    if has_strength or has_numeric_hint:
        reasons.append("strength pattern")
    if has_rx_or_index:
        reasons.append("prescription line item")
    reason_text = f"Detected {', '.join(reasons) or 'medicine pattern'}"
    return cleaned, reason_text


def extract_medicine_candidates(ocr_lines: Iterable[OCRLine]) -> list[ExtractedCandidate]:
    """Extract deduplicated probable medicine names from OCR lines."""
    by_key: dict[str, ExtractedCandidate] = {}
    order: list[str] = []

    for idx, line in enumerate(ocr_lines, start=1):
        cleaned = _clean_candidate_line(line.text)
        if not cleaned:
            continue
        name, reason = cleaned
        key = normalize_text(name)
        if not key:
            continue
        candidate = ExtractedCandidate(
            candidate_id=f"cand-{idx}",
            raw_line=line.text,
            extracted_name=name,
            ocr_confidence=line.confidence,
            extraction_reason=reason,
        )
        if key not in by_key:
            by_key[key] = candidate
            order.append(key)
        else:
            existing = by_key[key]
            if (line.confidence or -1.0) > (existing.ocr_confidence or -1.0):
                by_key[key] = candidate

    return [by_key[k] for k in order]


def _query_postgresql_matches(db: Session, query_name: str, limit: int = 5) -> tuple[list[Medicine], bool]:
    """
    Match a candidate medicine name against actual PostgreSQL records.
    Returns (matched_medicines, is_exact_name_or_ingredient_match).
    """
    raw_q = " ".join(query_name.split())
    q_norm = normalize_text(raw_q)
    if not q_norm:
        return [], False

    # Strip trailing dosage words / unit suffixes for normalized matching (e.g. "Dolo 650mg" -> "dolo 650")
    q_compact = re.sub(r"\b(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|gm|ml)\b", r"\1", q_norm)
    q_compact = LEADING_FORM_PREFIX_RE.sub("", q_compact)
    q_compact = re.sub(r"\s+(?:tablet|tablets|tab|capsule|capsules|cap|syrup|injection)$", "", q_compact).strip()
    search_terms = [q_norm]
    if q_compact and q_compact != q_norm:
        search_terms.append(q_compact)

    ing_norm = normalize_ingredient_name(raw_q)
    if ing_norm and ing_norm not in search_terms:
        search_terms.append(ing_norm)

    # 1. Fast exact/prefix brand lookup (uses idx_medicines_normalized_brand_name)
    exact_clauses = []
    for term in search_terms:
        exact_clauses.append(Medicine.normalized_brand_name == term)
        exact_clauses.append(Medicine.normalized_brand_name.startswith(f"{term} "))
    exact_stmt = (
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
        )
        .where(or_(*exact_clauses))
        .order_by(
            case(
                (Medicine.normalized_brand_name.in_(search_terms), 0),
                else_=1,
            ),
            Medicine.is_discontinued.asc(),
            Medicine.brand_name.asc(),
            Medicine.id.asc(),
        )
        .limit(limit)
    )
    exact_rows = list(db.execute(exact_stmt).scalars().all())
    if exact_rows:
        exact_hit = any(
            m.normalized_brand_name in search_terms
            or any(m.normalized_brand_name.startswith(f"{term} ") for term in search_terms)
            for m in exact_rows
        )
        return exact_rows, exact_hit

    # 2. Exact active ingredient match (uses ix_ingredients_normalized_name)
    if ing_norm:
        ing_ids = list(
            db.execute(select(Ingredient.id).where(Ingredient.normalized_name == ing_norm)).scalars().all()
        )
        if ing_ids:
            ing_stmt = (
                select(Medicine)
                .join(MedicineIngredient, MedicineIngredient.medicine_id == Medicine.id)
                .options(
                    selectinload(Medicine.manufacturer),
                    selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
                    selectinload(Medicine.prices),
                )
                .where(MedicineIngredient.ingredient_id.in_(ing_ids))
                .order_by(Medicine.is_discontinued.asc(), Medicine.brand_name.asc(), Medicine.id.asc())
                .limit(limit)
            )
            ing_rows = list(db.execute(ing_stmt).scalars().all())
            if ing_rows:
                return ing_rows, True

    # 3. Fallback partial/FTS search (always marked uncertain / needs_review)
    fuzzy_clauses = [Medicine.normalized_brand_name.ilike(f"%{term}%") for term in search_terms if len(term) >= 3]
    for term in search_terms:
        if len(term) >= 3:
            fuzzy_clauses.append(Medicine.search_vector.op("@@")(func.plainto_tsquery("english", term)))

    if not fuzzy_clauses:
        return [], False

    fuzzy_stmt = (
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
        )
        .where(or_(*fuzzy_clauses))
        .order_by(Medicine.is_discontinued.asc(), Medicine.brand_name.asc(), Medicine.id.asc())
        .limit(limit)
    )
    return list(db.execute(fuzzy_stmt).scalars().all()), False


def match_candidates_against_db(
    db: Session,
    candidates: Iterable[ExtractedCandidate],
    *,
    manual_override: bool = False,
) -> list[CandidateMatchOutcome]:
    """Match extracted candidate names against PostgreSQL and flag uncertain results conservatively."""
    outcomes: list[CandidateMatchOutcome] = []
    for candidate in candidates:
        matched_rows, is_exact_hit = _query_postgresql_matches(db, candidate.extracted_name, limit=5)

        if not matched_rows:
            outcomes.append(
                CandidateMatchOutcome(
                    candidate=candidate,
                    confidence_status="unmatched",
                    needs_review=True,
                    review_reason="No matching medicine record found in PostgreSQL; edit the name and re-match or search manually.",
                    matched_medicines=[],
                )
            )
            continue

        ocr_uncertain = (
            not manual_override
            and candidate.ocr_confidence is not None
            and candidate.ocr_confidence < OCR_CONFIDENCE_THRESHOLD
        )
        reasons: list[str] = []
        if ocr_uncertain:
            reasons.append(
                f"Low OCR confidence ({candidate.ocr_confidence:.1f}%); please confirm spelling."
            )
        if not is_exact_hit:
            reasons.append("Partial or fuzzy database match; verify exact brand, salt, and strength.")
        if len(matched_rows) > 1:
            reasons.append(f"Found {len(matched_rows)} matching formulations; confirm the intended product.")

        if reasons:
            outcomes.append(
                CandidateMatchOutcome(
                    candidate=candidate,
                    confidence_status="needs_review",
                    needs_review=True,
                    review_reason=" ".join(reasons),
                    matched_medicines=matched_rows,
                )
            )
        else:
            outcomes.append(
                CandidateMatchOutcome(
                    candidate=candidate,
                    confidence_status="high_confidence",
                    needs_review=False,
                    review_reason=None,
                    matched_medicines=matched_rows,
                )
            )

    return outcomes


def process_prescription_upload(
    db: Session,
    *,
    filename: str,
    content_type: str | None,
    payload: bytes,
) -> OCRPrescriptionResult:
    """End-to-end validated OCR extraction and conservative PostgreSQL matching."""
    _, resolved_mime, page_count, ocr_lines = run_ocr_on_upload(
        filename=filename,
        content_type=content_type,
        payload=payload,
    )
    extracted_text = "\n".join(line.text for line in ocr_lines).strip()
    warnings: list[str] = []

    if not extracted_text:
        warnings.append(
            "No readable text was detected by Tesseract OCR. Try a clearer, well-lit image or search medicines manually."
        )
        return OCRPrescriptionResult(
            filename=filename,
            content_type=resolved_mime,
            file_size_bytes=len(payload),
            page_count=page_count,
            extracted_text="",
            outcomes=[],
            warnings=warnings,
        )

    candidates = extract_medicine_candidates(ocr_lines)
    if not candidates:
        warnings.append(
            "OCR extracted text, but no clear medicine names were identified automatically. "
            "Review the extracted text and add or search medicine names manually."
        )
        return OCRPrescriptionResult(
            filename=filename,
            content_type=resolved_mime,
            file_size_bytes=len(payload),
            page_count=page_count,
            extracted_text=extracted_text,
            outcomes=[],
            warnings=warnings,
        )

    outcomes = match_candidates_against_db(db, candidates, manual_override=False)
    if any(o.needs_review for o in outcomes):
        warnings.append(
            "One or more extracted medicines require manual verification before choosing an alternative."
        )

    return OCRPrescriptionResult(
        filename=filename,
        content_type=resolved_mime,
        file_size_bytes=len(payload),
        page_count=page_count,
        extracted_text=extracted_text,
        outcomes=outcomes,
        warnings=warnings,
    )
