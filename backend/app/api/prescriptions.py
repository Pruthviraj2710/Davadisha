from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.api.medicines import _serialize_summary
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import (
    check_and_record_ocr_rematch_rate_limit,
    check_and_record_ocr_upload_rate_limit,
    get_client_ip,
)
from app.schemas.prescription import (
    ExtractedMedicineCandidateResponse,
    MatchedMedicineEntryResponse,
    PrescriptionMatchRequest,
    PrescriptionMatchResponse,
    PrescriptionUploadResponse,
    UnmatchedMedicineEntryResponse,
)
from app.services.prescription_ocr import (
    CandidateMatchOutcome,
    ExtractedCandidate,
    OCRServiceUnavailableError,
    PrescriptionValidationError,
    match_candidates_against_db,
    process_prescription_upload,
)

router = APIRouter(prefix="/prescriptions", tags=["prescriptions"])


def _serialize_outcomes(
    outcomes: list[CandidateMatchOutcome],
) -> tuple[
    list[ExtractedMedicineCandidateResponse],
    list[MatchedMedicineEntryResponse],
    list[UnmatchedMedicineEntryResponse],
]:
    extracted_candidates: list[ExtractedMedicineCandidateResponse] = []
    matched_medicines: list[MatchedMedicineEntryResponse] = []
    unmatched_names: list[UnmatchedMedicineEntryResponse] = []

    seen_med_ids: set[int] = set()
    for outcome in outcomes:
        cand = outcome.candidate
        serialized_meds = [_serialize_summary(med) for med in outcome.matched_medicines]

        extracted_candidates.append(
            ExtractedMedicineCandidateResponse(
                candidate_id=cand.candidate_id,
                raw_line=cand.raw_line,
                extracted_name=cand.extracted_name,
                ocr_confidence=cand.ocr_confidence,
                extraction_reason=cand.extraction_reason,
                confidence_status=outcome.confidence_status,
                needs_review=outcome.needs_review,
                review_reason=outcome.review_reason,
                matched_medicines=serialized_meds,
            )
        )

        if serialized_meds:
            for med_summary in serialized_meds:
                if med_summary.id in seen_med_ids:
                    continue
                seen_med_ids.add(med_summary.id)
                matched_medicines.append(
                    MatchedMedicineEntryResponse(
                        extracted_name=cand.extracted_name,
                        confidence_status=outcome.confidence_status,
                        needs_review=outcome.needs_review,
                        review_reason=outcome.review_reason,
                        ocr_confidence=cand.ocr_confidence,
                        medicine=med_summary,
                    )
                )
        else:
            unmatched_names.append(
                UnmatchedMedicineEntryResponse(
                    raw_line=cand.raw_line,
                    extracted_name=cand.extracted_name,
                    ocr_confidence=cand.ocr_confidence,
                    reason=outcome.review_reason or "No matching medicine found in database.",
                )
            )

    return extracted_candidates, matched_medicines, unmatched_names


async def _read_bounded_upload(upload: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(min(1024 * 1024, max_bytes - total + 1))
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            max_mb = max_bytes / (1024 * 1024)
            raise PrescriptionValidationError(
                f"Prescription file exceeds maximum allowed size of {max_mb:.1f} MB.",
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/upload", response_model=PrescriptionUploadResponse)
async def upload_prescription(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> PrescriptionUploadResponse:
    """Upload a prescription image or PDF, run Tesseract OCR, and match against PostgreSQL."""
    check_and_record_ocr_upload_rate_limit(get_client_ip(request))
    settings = get_settings()
    filename = file.filename or "prescription"
    try:
        payload = await _read_bounded_upload(file, settings.MAX_OCR_IMAGE_BYTES)
        result = await run_in_threadpool(
            process_prescription_upload,
            db,
            filename=filename,
            content_type=file.content_type,
            payload=payload,
        )
    except PrescriptionValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except OCRServiceUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    finally:
        await file.close()

    extracted_candidates, matched_medicines, unmatched_names = _serialize_outcomes(result.outcomes)
    return PrescriptionUploadResponse(
        filename=result.filename,
        content_type=result.content_type,
        file_size_bytes=result.file_size_bytes,
        page_count=result.page_count,
        extracted_text=result.extracted_text,
        extracted_candidates=extracted_candidates,
        matched_medicines=matched_medicines,
        unmatched_names=unmatched_names,
        warnings=result.warnings,
    )


@router.post("/match", response_model=PrescriptionMatchResponse)
def rematch_medicine_names(
    body: PrescriptionMatchRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> PrescriptionMatchResponse:
    """Re-match user-corrected or manually entered medicine names against PostgreSQL."""
    check_and_record_ocr_rematch_rate_limit(get_client_ip(request))
    cleaned_names = [" ".join(name.split()) for name in body.names if name and name.strip()]
    if not cleaned_names:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one non-empty medicine name to match.",
        )

    candidates = [
        ExtractedCandidate(
            candidate_id=f"manual-{idx}",
            raw_line=name,
            extracted_name=name,
            ocr_confidence=None,
            extraction_reason="User-verified medicine name",
        )
        for idx, name in enumerate(cleaned_names, start=1)
    ]
    outcomes = match_candidates_against_db(db, candidates, manual_override=True)
    extracted_candidates, matched_medicines, unmatched_names = _serialize_outcomes(outcomes)

    warnings: list[str] = []
    if unmatched_names:
        warnings.append(
            "Some medicine names did not match any catalog record. Try removing pack details or searching by active salt."
        )

    return PrescriptionMatchResponse(
        extracted_candidates=extracted_candidates,
        matched_medicines=matched_medicines,
        unmatched_names=unmatched_names,
        warnings=warnings,
    )
