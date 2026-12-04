from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.medicine import (
    MedicineIngredientResponse,
    MedicinePriceResponse,
    MedicineSourceResponse,
    MedicineSummaryResponse,
)

MedicineCategoryLiteral = Literal["branded", "generic", "jan_aushadhi"]
VerificationStatusLiteral = Literal["verified", "unverified", "pending_review", "deprecated"]
AdminQualityFilterLiteral = Literal[
    "all",
    "missing_composition",
    "missing_pack",
    "unverified_price",
    "pending_review_price",
    "verified_price",
    "missing_price",
    "discontinued",
]
ImportDatasetFormatLiteral = Literal["indian_medicine_catalog", "jan_aushadhi_pmbi"]


class AdminDataImportBatchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source_name: str
    file_name: str
    records_total: int
    records_inserted: int
    records_skipped: int
    status: str
    imported_by: int | None = None
    imported_at: datetime


class AdminAuditLogResponse(BaseModel):
    id: int
    user_id: int | None = None
    user_email: str | None = None
    entity_type: str
    entity_id: int
    action: str
    changes_payload: dict[str, Any] | None = None
    created_at: datetime


class AdminOverviewResponse(BaseModel):
    total_medicines: int
    branded_count: int
    generic_count: int
    jan_aushadhi_count: int
    discontinued_count: int
    total_manufacturers: int
    total_ingredients: int
    missing_composition_count: int
    missing_dosage_form_count: int
    missing_pack_info_count: int
    verified_prices_count: int
    unverified_prices_count: int
    pending_review_prices_count: int
    missing_price_count: int
    recent_import_batches: list[AdminDataImportBatchResponse] = []
    recent_audit_logs: list[AdminAuditLogResponse] = []


class AdminMedicineRowResponse(MedicineSummaryResponse):
    has_complete_composition: bool
    composition_issue: str | None = None
    sources: list[MedicineSourceResponse] = []
    updated_at: datetime | None = None


class AdminMedicineDetailResponse(AdminMedicineRowResponse):
    prices: list[MedicinePriceResponse] = []
    created_at: datetime | None = None


class AdminMedicineListResponse(BaseModel):
    query: str
    total: int
    page: int
    limit: int
    items: list[AdminMedicineRowResponse]


class AdminIngredientInput(BaseModel):
    ingredient_name: str = Field(..., min_length=1, max_length=255)
    raw_strength_text: str | None = Field(None, max_length=120)
    ingredient_strength: Decimal | None = Field(None, gt=0, allow_inf_nan=False)
    strength_unit: str | None = Field(None, max_length=32)


class AdminPriceUpdateRequest(BaseModel):
    mrp: Decimal | None = Field(None, ge=0, allow_inf_nan=False)
    selling_price: Decimal | None = Field(None, ge=0, allow_inf_nan=False)
    currency: str = Field("INR", min_length=3, max_length=8)
    source: str = Field(..., min_length=2, max_length=200)
    source_url: str | None = Field(None, max_length=500)
    source_reference: str | None = Field(None, max_length=500)
    verification_status: VerificationStatusLiteral = "pending_review"
    mark_verified: bool = False
    last_updated: datetime | None = None


class AdminMedicineCreateRequest(BaseModel):
    brand_name: str = Field(..., min_length=1, max_length=350)
    category: MedicineCategoryLiteral
    jan_aushadhi_code: str | None = Field(None, max_length=64)
    manufacturer_name: str | None = Field(None, max_length=255)
    dosage_form: str | None = Field(None, max_length=100)
    route: str | None = Field(None, max_length=100)
    pack_size: Decimal | None = Field(None, gt=0, allow_inf_nan=False)
    pack_unit: str | None = Field(None, max_length=64)
    pack_label: str | None = Field(None, max_length=200)
    is_discontinued: bool = False
    ingredients: list[AdminIngredientInput] = []
    initial_price: AdminPriceUpdateRequest | None = None


class AdminMedicineUpdateRequest(BaseModel):
    brand_name: str = Field(..., min_length=1, max_length=350)
    category: MedicineCategoryLiteral
    jan_aushadhi_code: str | None = Field(None, max_length=64)
    manufacturer_name: str | None = Field(None, max_length=255)
    dosage_form: str | None = Field(None, max_length=100)
    route: str | None = Field(None, max_length=100)
    pack_size: Decimal | None = Field(None, gt=0, allow_inf_nan=False)
    pack_unit: str | None = Field(None, max_length=64)
    pack_label: str | None = Field(None, max_length=200)
    is_discontinued: bool = False
    ingredients: list[AdminIngredientInput] = []


class AdminDatasetImportResponse(BaseModel):
    batch: AdminDataImportBatchResponse
    dataset_format: ImportDatasetFormatLiteral
    duplicate_count: int
    invalid_row_count: int
    prices_verification_status: str
    sample_errors: list[str] = []


class AdminImportHistoryResponse(BaseModel):
    batches: list[AdminDataImportBatchResponse] = []
