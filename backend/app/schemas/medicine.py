from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict


class ManufacturerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    country: str | None = None


class MedicineIngredientResponse(BaseModel):
    ingredient_id: int
    ingredient_name: str
    normalized_name: str
    ingredient_strength: Decimal | None = None
    strength_unit: str | None = None
    raw_strength_text: str | None = None
    display_order: int


class MedicinePriceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    mrp: Decimal | None = None
    selling_price: Decimal | None = None
    price_per_unit: Decimal | None = None
    currency: str
    source: str
    source_url: str | None = None
    source_reference: str | None = None
    verified: bool
    verification_status: str
    is_current: bool
    last_updated: datetime | None = None


class MedicineSourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source_name: str
    source_url: str | None = None
    licence: str | None = None
    source_record_id: str | None = None
    imported_at: datetime | None = None


class MedicineSummaryResponse(BaseModel):
    id: int
    brand_name: str
    slug: str
    category: str
    jan_aushadhi_code: str | None = None
    manufacturer: ManufacturerResponse | None = None
    manufacturer_name: str | None = None
    dosage_form: str | None = None
    strength: str | None = None
    route: str | None = None
    pack_size: Decimal | None = None
    pack_unit: str | None = None
    pack_label: str | None = None
    is_discontinued: bool
    composition_summary: str | None = None
    ingredients: list[MedicineIngredientResponse] = []
    current_price: MedicinePriceResponse | None = None


class SpellingSuggestionItem(BaseModel):
    text: str
    label: str
    kind: Literal["brand", "ingredient"]


class MedicineSuggestionItem(BaseModel):
    id: int
    name: str
    composition: str | None = None
    strength: str | None = None
    dosage_form: str | None = None
    category: str
    is_discontinued: bool = False
    match_type: Literal["exact", "prefix", "substring", "fuzzy"]


class MedicineSuggestionsResponse(BaseModel):
    query: str
    limit: int
    suggestions: list[MedicineSuggestionItem] = []
    did_you_mean: list[SpellingSuggestionItem] = []


class MedicineSearchResponse(BaseModel):
    query: str
    total: int
    page: int
    limit: int
    items: list[MedicineSummaryResponse]
    did_you_mean: list[SpellingSuggestionItem] = []


class PopularCategoryResponse(BaseModel):
    slug: str
    label: str
    query: str
    description: str
    medicine_count: int | None = None


class CategoriesResponse(BaseModel):
    categories: list[PopularCategoryResponse]


class MedicineDetailResponse(MedicineSummaryResponse):
    prices: list[MedicinePriceResponse] = []
    sources: list[MedicineSourceResponse] = []
    created_at: datetime | None = None
    updated_at: datetime | None = None


class IngredientComparisonResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ingredient_name: str
    normalized_name: str
    reference_strength: str | None = None
    candidate_strength: str | None = None
    status: str
    reason: str


class EquivalenceMatchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    candidate_id: int
    brand_name: str
    slug: str
    category: str
    manufacturer_name: str | None = None
    dosage_form: str | None = None
    strength: str | None = None
    route: str | None = None
    pack_size: Decimal | None = None
    pack_unit: str | None = None
    pack_label: str | None = None
    pack_size_differs: bool
    pack_size_note: str | None = None
    is_discontinued: bool
    classification: str
    professional_review_required: bool
    has_complete_composition: bool
    matching_reasons: list[str] = []
    mismatches: list[str] = []
    ingredient_comparisons: list[IngredientComparisonResponse] = []


class ReferencePriceSnapshotResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    price_available: bool
    price_status: str
    price_display: str
    currency: str
    mrp: Decimal | None = None
    selling_price: Decimal | None = None
    effective_price: Decimal | None = None
    pack_size: Decimal | None = None
    pack_unit: str | None = None
    pack_label: str | None = None
    unit_price: Decimal | None = None
    source: str | None = None
    source_url: str | None = None
    source_reference: str | None = None
    verified: bool
    verification_status: str | None = None
    last_updated: datetime | None = None
    unavailable_reason: str | None = None


class PriceComparisonEntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    candidate_id: int
    brand_name: str
    slug: str
    category: str
    manufacturer_name: str | None = None
    dosage_form: str | None = None
    strength: str | None = None
    route: str | None = None
    is_discontinued: bool
    classification: str
    matching_reasons: list[str] = []
    mismatches: list[str] = []
    pack_size_differs: bool
    pack_size_note: str | None = None
    price_available: bool
    price_status: str
    price_display: str
    comparable: bool
    currency: str
    mrp: Decimal | None = None
    selling_price: Decimal | None = None
    effective_price: Decimal | None = None
    pack_size: Decimal | None = None
    pack_unit: str | None = None
    pack_label: str | None = None
    unit_price: Decimal | None = None
    savings_per_unit: Decimal | None = None
    savings_for_reference_pack: Decimal | None = None
    savings_percentage: Decimal | None = None
    is_cheaper_than_reference: bool | None = None
    source: str | None = None
    source_url: str | None = None
    source_reference: str | None = None
    verified: bool
    verification_status: str | None = None
    last_updated: datetime | None = None
    unavailable_reason: str | None = None


class ExcludedCandidateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    candidate_id: int
    brand_name: str
    classification: str
    reason: str


class MedicineAlternativesResponse(BaseModel):
    reference_medicine_id: int
    reference_brand_name: str
    reference_category: str
    reference_dosage_form: str | None = None
    reference_strength: str | None = None
    reference_route: str | None = None
    reference_price: ReferencePriceSnapshotResponse
    jan_aushadhi_available: bool
    jan_aushadhi_count: int
    comparable_count: int
    unavailable_count: int
    has_complete_composition: bool
    limit_per_group: int = 10
    offset: int = 0
    has_more_exact: bool = False
    has_more_different_formulation: bool = False
    has_more_therapeutic_alternatives: bool = False
    warnings: list[str] = []
    exact_matches: list[EquivalenceMatchResponse] = []
    different_formulation_or_strength: list[EquivalenceMatchResponse] = []
    therapeutic_alternatives: list[EquivalenceMatchResponse] = []
    comparisons: list[PriceComparisonEntryResponse] = []
    excluded_non_exact: list[ExcludedCandidateResponse] = []
