from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class RecordComparisonRequest(BaseModel):
    reference_medicine_id: int = Field(..., ge=1)
    alternative_medicine_id: int = Field(..., ge=1)


class ComparisonMedicineSnapshotResponse(BaseModel):
    medicine_id: int
    brand_name: str
    category: str
    manufacturer_name: str | None = None
    dosage_form: str | None = None
    strength: str | None = None
    pack_size: Decimal | None = None
    pack_unit: str | None = None
    pack_label: str | None = None
    effective_price: Decimal
    unit_price: Decimal
    currency: str = "INR"
    source: str | None = None
    source_url: str | None = None
    last_updated: datetime | None = None
    verified: bool
    verification_status: str | None = None


class SavedComparisonRecordResponse(BaseModel):
    id: int
    compared_at: datetime
    classification: str
    pack_size_differs: bool
    pack_size_note: str | None = None
    currency: str = "INR"
    original_medicine: ComparisonMedicineSnapshotResponse
    alternative_medicine: ComparisonMedicineSnapshotResponse
    original_pack_cost: Decimal
    alternative_comparable_cost: Decimal
    savings_per_unit: Decimal
    estimated_savings: Decimal
    savings_percentage: Decimal


class CostSummaryResponse(BaseModel):
    currency: str = "INR"
    original_total_cost: Decimal
    alternative_total_cost: Decimal
    net_savings: Decimal
    average_savings_percentage: Decimal | None = None


class MonthlySavingsBucketResponse(BaseModel):
    month: str
    label: str
    comparison_count: int
    original_cost: Decimal
    alternative_cost: Decimal
    estimated_savings: Decimal


class ComparedMedicineFilterOptionResponse(BaseModel):
    medicine_id: int
    brand_name: str
    category: str


class AppliedSavingsFiltersResponse(BaseModel):
    date_from: date | None = None
    date_to: date | None = None
    medicine: str | None = None
    verified_alternative_only: bool = False


class SavingsDashboardResponse(BaseModel):
    total_estimated_savings: Decimal
    total_medicines_compared: int
    total_comparisons: int
    verified_alternative_comparisons: int
    cost_summary: CostSummaryResponse
    monthly_savings: list[MonthlySavingsBucketResponse] = []
    recent_comparisons: list[SavedComparisonRecordResponse] = []
    available_medicines: list[ComparedMedicineFilterOptionResponse] = []
    filters: AppliedSavingsFiltersResponse
    has_any_history: bool
    storage_note: str
