from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.medicine import MedicineSummaryResponse


class ExtractedMedicineCandidateResponse(BaseModel):
    candidate_id: str
    raw_line: str
    extracted_name: str
    ocr_confidence: float | None = None
    extraction_reason: str
    confidence_status: str  # "high_confidence" | "needs_review" | "unmatched"
    needs_review: bool
    review_reason: str | None = None
    matched_medicines: list[MedicineSummaryResponse] = []


class MatchedMedicineEntryResponse(BaseModel):
    extracted_name: str
    confidence_status: str
    needs_review: bool
    review_reason: str | None = None
    ocr_confidence: float | None = None
    medicine: MedicineSummaryResponse


class UnmatchedMedicineEntryResponse(BaseModel):
    raw_line: str
    extracted_name: str
    ocr_confidence: float | None = None
    reason: str


class PrescriptionUploadResponse(BaseModel):
    filename: str
    content_type: str
    file_size_bytes: int
    page_count: int
    extracted_text: str
    extracted_candidates: list[ExtractedMedicineCandidateResponse] = []
    matched_medicines: list[MatchedMedicineEntryResponse] = []
    unmatched_names: list[UnmatchedMedicineEntryResponse] = []
    warnings: list[str] = []


class PrescriptionMatchRequest(BaseModel):
    names: list[str] = Field(..., min_length=1, max_length=30)


class PrescriptionMatchResponse(BaseModel):
    extracted_candidates: list[ExtractedMedicineCandidateResponse] = []
    matched_medicines: list[MatchedMedicineEntryResponse] = []
    unmatched_names: list[UnmatchedMedicineEntryResponse] = []
    warnings: list[str] = []
