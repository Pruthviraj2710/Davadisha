export type MedicineCategory = "branded" | "generic" | "jan_aushadhi";

export type MatchClassification =
  | "EXACT_COMPOSITION_MATCH"
  | "DIFFERENT_FORMULATION_OR_STRENGTH"
  | "THERAPEUTIC_ALTERNATIVE"
  | "INSUFFICIENT_DATA"
  | "NO_MATCH";

export interface HealthResponse {
  status: string;
  database: string;
  service: string;
}

export interface ManufacturerInfo {
  id: number;
  name: string;
  country: string | null;
}

export interface MedicineIngredientItem {
  ingredient_id: number;
  ingredient_name: string;
  normalized_name: string;
  ingredient_strength: string | number | null;
  strength_unit: string | null;
  raw_strength_text: string | null;
  display_order: number;
}

export interface MedicinePriceItem {
  id: number;
  mrp: string | number | null;
  selling_price: string | number | null;
  price_per_unit: string | number | null;
  currency: string;
  source: string;
  source_url: string | null;
  source_reference: string | null;
  verified: boolean;
  verification_status: string;
  is_current: boolean;
  last_updated: string | null;
}

export interface MedicineSourceItem {
  id: number;
  source_name: string;
  source_url: string | null;
  licence: string | null;
  source_record_id: string | null;
  imported_at: string | null;
}

export interface MedicineSummary {
  id: number;
  brand_name: string;
  slug: string;
  category: MedicineCategory;
  jan_aushadhi_code: string | null;
  manufacturer: ManufacturerInfo | null;
  manufacturer_name?: string | null;
  dosage_form: string | null;
  strength: string | null;
  route: string | null;
  pack_size: string | number | null;
  pack_unit: string | null;
  pack_label: string | null;
  is_discontinued: boolean;
  composition_summary?: string | null;
  ingredients?: MedicineIngredientItem[];
  current_price?: MedicinePriceItem | null;
}

export interface SpellingSuggestionItem {
  text: string;
  label: string;
  kind: "brand" | "ingredient";
}

export interface MedicineSuggestionItem {
  id: number;
  name: string;
  composition: string | null;
  strength: string | null;
  dosage_form: string | null;
  category: string;
  is_discontinued: boolean;
  match_type: "exact" | "prefix" | "substring" | "fuzzy";
}

export interface MedicineSuggestionsResponse {
  query: string;
  limit: number;
  suggestions: MedicineSuggestionItem[];
  did_you_mean: SpellingSuggestionItem[];
}

export interface MedicineSearchResponse {
  query: string;
  total: number;
  page: number;
  limit: number;
  items: MedicineSummary[];
  did_you_mean?: SpellingSuggestionItem[];
}

export interface PopularCategoryItem {
  slug: string;
  label: string;
  query: string;
  description: string;
  medicine_count: number | null;
}

export interface MedicineDetailResponse extends MedicineSummary {
  ingredients: MedicineIngredientItem[];
  prices: MedicinePriceItem[];
  sources: MedicineSourceItem[];
  created_at?: string | null;
  updated_at?: string | null;
}

export interface IngredientComparison {
  ingredient_name: string;
  normalized_name: string;
  reference_strength: string | null;
  candidate_strength: string | null;
  status: string;
  reason: string;
}

export interface EquivalenceMatchItem {
  candidate_id: number;
  brand_name: string;
  slug: string;
  category: MedicineCategory;
  manufacturer_name: string | null;
  dosage_form: string | null;
  strength: string | null;
  route: string | null;
  pack_size: string | number | null;
  pack_unit: string | null;
  pack_label: string | null;
  pack_size_differs: boolean;
  pack_size_note: string | null;
  is_discontinued: boolean;
  classification: MatchClassification;
  professional_review_required: boolean;
  has_complete_composition: boolean;
  matching_reasons: string[];
  mismatches: string[];
  ingredient_comparisons: IngredientComparison[];
}

export interface PriceComparisonEntry {
  candidate_id: number;
  brand_name: string;
  slug: string;
  category: MedicineCategory;
  manufacturer_name: string | null;
  dosage_form: string | null;
  strength: string | null;
  route: string | null;
  is_discontinued: boolean;
  classification: MatchClassification;
  matching_reasons: string[];
  mismatches: string[];
  pack_size_differs: boolean;
  pack_size_note: string | null;
  price_available: boolean;
  price_status: "available" | "unavailable";
  price_display: string;
  comparable: boolean;
  currency: string;
  mrp: string | number | null;
  selling_price: string | number | null;
  effective_price: string | number | null;
  pack_size: string | number | null;
  pack_unit: string | null;
  pack_label: string | null;
  unit_price: string | number | null;
  savings_per_unit: string | number | null;
  savings_for_reference_pack: string | number | null;
  savings_percentage: string | number | null;
  is_cheaper_than_reference: boolean | null;
  source: string | null;
  source_url: string | null;
  source_reference: string | null;
  verified: boolean;
  verification_status: string | null;
  last_updated: string | null;
  unavailable_reason: string | null;
}

export interface ReferencePriceSnapshot {
  price_available: boolean;
  price_status: "available" | "unavailable";
  price_display: string;
  currency: string;
  mrp: string | number | null;
  selling_price: string | number | null;
  effective_price: string | number | null;
  pack_size: string | number | null;
  pack_unit: string | null;
  pack_label: string | null;
  unit_price: string | number | null;
  source: string | null;
  source_url: string | null;
  source_reference: string | null;
  verified: boolean;
  verification_status: string | null;
  last_updated: string | null;
  unavailable_reason: string | null;
}

export interface MedicineComparisonResponse {
  reference_medicine_id: number;
  reference_brand_name: string;
  reference_category: MedicineCategory;
  reference_dosage_form: string | null;
  reference_strength: string | null;
  reference_route: string | null;
  reference_price: ReferencePriceSnapshot;
  jan_aushadhi_available: boolean;
  jan_aushadhi_count: number;
  comparable_count: number;
  unavailable_count: number;
  has_complete_composition: boolean;
  limit_per_group?: number;
  offset?: number;
  has_more_exact?: boolean;
  has_more_different_formulation?: boolean;
  has_more_therapeutic_alternatives?: boolean;
  warnings: string[];
  exact_matches: EquivalenceMatchItem[];
  different_formulation_or_strength: EquivalenceMatchItem[];
  therapeutic_alternatives: EquivalenceMatchItem[];
  comparisons: PriceComparisonEntry[];
  excluded_non_exact: Array<{
    candidate_id: number;
    brand_name: string;
    classification: MatchClassification;
    reason: string;
  }>;
}

export type CandidateConfidenceStatus = "high_confidence" | "needs_review" | "unmatched";

export interface ExtractedMedicineCandidate {
  candidate_id: string;
  raw_line: string;
  extracted_name: string;
  ocr_confidence: number | null;
  extraction_reason: string;
  confidence_status: CandidateConfidenceStatus;
  needs_review: boolean;
  review_reason: string | null;
  matched_medicines: MedicineSummary[];
}

export interface MatchedMedicineEntry {
  extracted_name: string;
  confidence_status: CandidateConfidenceStatus;
  needs_review: boolean;
  review_reason: string | null;
  ocr_confidence: number | null;
  medicine: MedicineSummary;
}

export interface UnmatchedMedicineEntry {
  raw_line: string;
  extracted_name: string;
  ocr_confidence: number | null;
  reason: string;
}

export interface PrescriptionUploadResponse {
  filename: string;
  content_type: string;
  file_size_bytes: number;
  page_count: number;
  extracted_text: string;
  extracted_candidates: ExtractedMedicineCandidate[];
  matched_medicines: MatchedMedicineEntry[];
  unmatched_names: UnmatchedMedicineEntry[];
  warnings: string[];
}

export interface PrescriptionMatchResponse {
  extracted_candidates: ExtractedMedicineCandidate[];
  matched_medicines: MatchedMedicineEntry[];
  unmatched_names: UnmatchedMedicineEntry[];
  warnings: string[];
}

export interface ComparisonMedicineSnapshot {
  medicine_id: number;
  brand_name: string;
  category: MedicineCategory;
  manufacturer_name: string | null;
  dosage_form: string | null;
  strength: string | null;
  pack_size: string | number | null;
  pack_unit: string | null;
  pack_label: string | null;
  effective_price: string | number;
  unit_price: string | number;
  currency: string;
  source: string | null;
  source_url: string | null;
  last_updated: string | null;
  verified: boolean;
  verification_status: string | null;
}

export interface SavedComparisonRecord {
  id: number;
  compared_at: string;
  classification: MatchClassification;
  pack_size_differs: boolean;
  pack_size_note: string | null;
  currency: string;
  original_medicine: ComparisonMedicineSnapshot;
  alternative_medicine: ComparisonMedicineSnapshot;
  original_pack_cost: string | number;
  alternative_comparable_cost: string | number;
  savings_per_unit: string | number;
  estimated_savings: string | number;
  savings_percentage: string | number;
}

export interface CostSummary {
  currency: string;
  original_total_cost: string | number;
  alternative_total_cost: string | number;
  net_savings: string | number;
  average_savings_percentage: string | number | null;
}

export interface MonthlySavingsBucket {
  month: string;
  label: string;
  comparison_count: number;
  original_cost: string | number;
  alternative_cost: string | number;
  estimated_savings: string | number;
}

export interface ComparedMedicineFilterOption {
  medicine_id: number;
  brand_name: string;
  category: MedicineCategory;
}

export interface AppliedSavingsFilters {
  date_from: string | null;
  date_to: string | null;
  medicine: string | null;
  verified_alternative_only: boolean;
}

export interface SavingsDashboardResponse {
  total_estimated_savings: string | number;
  total_medicines_compared: number;
  total_comparisons: number;
  verified_alternative_comparisons: number;
  cost_summary: CostSummary;
  monthly_savings: MonthlySavingsBucket[];
  recent_comparisons: SavedComparisonRecord[];
  available_medicines: ComparedMedicineFilterOption[];
  filters: AppliedSavingsFilters;
  has_any_history: boolean;
  storage_note: string;
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: string;
  is_active: boolean;
  created_at: string | null;
}

export interface LoginTokenResponse {
  access_token: string;
  token_type: string;
  expires_in_seconds: number;
  user: AuthUser;
}

export type AdminQualityFilter =
  | "all"
  | "missing_composition"
  | "missing_pack"
  | "unverified_price"
  | "pending_review_price"
  | "verified_price"
  | "missing_price"
  | "discontinued";

export type VerificationStatus = "verified" | "unverified" | "pending_review" | "deprecated";

export type ImportDatasetFormat = "indian_medicine_catalog" | "jan_aushadhi_pmbi";

export interface AdminDataImportBatch {
  id: number;
  source_name: string;
  file_name: string;
  records_total: number;
  records_inserted: number;
  records_skipped: number;
  status: string;
  imported_by: number | null;
  imported_at: string;
}

export interface AdminAuditLogEntry {
  id: number;
  user_id: number | null;
  user_email: string | null;
  entity_type: string;
  entity_id: number;
  action: string;
  changes_payload: Record<string, unknown> | null;
  created_at: string;
}

export interface AdminOverviewResponse {
  total_medicines: number;
  branded_count: number;
  generic_count: number;
  jan_aushadhi_count: number;
  discontinued_count: number;
  total_manufacturers: number;
  total_ingredients: number;
  missing_composition_count: number;
  missing_dosage_form_count: number;
  missing_pack_info_count: number;
  verified_prices_count: number;
  unverified_prices_count: number;
  pending_review_prices_count: number;
  missing_price_count: number;
  recent_import_batches: AdminDataImportBatch[];
  recent_audit_logs: AdminAuditLogEntry[];
}

export interface AdminMedicineRow extends MedicineSummary {
  has_complete_composition: boolean;
  composition_issue: string | null;
  sources: MedicineSourceItem[];
  updated_at: string | null;
}

export interface AdminMedicineDetail extends AdminMedicineRow {
  prices: MedicinePriceItem[];
  created_at: string | null;
}

export interface AdminMedicineListResponse {
  query: string;
  total: number;
  page: number;
  limit: number;
  items: AdminMedicineRow[];
}

export interface AdminIngredientInput {
  ingredient_name: string;
  raw_strength_text?: string | null;
  ingredient_strength?: number | string | null;
  strength_unit?: string | null;
}

export interface AdminPriceUpdatePayload {
  mrp?: number | string | null;
  selling_price?: number | string | null;
  currency?: string;
  source: string;
  source_url?: string | null;
  source_reference?: string | null;
  verification_status: VerificationStatus;
  mark_verified: boolean;
  last_updated?: string | null;
}

export interface AdminMedicineCreatePayload {
  brand_name: string;
  category: MedicineCategory;
  jan_aushadhi_code?: string | null;
  manufacturer_name?: string | null;
  dosage_form?: string | null;
  route?: string | null;
  pack_size?: number | string | null;
  pack_unit?: string | null;
  pack_label?: string | null;
  is_discontinued: boolean;
  ingredients: AdminIngredientInput[];
  initial_price?: AdminPriceUpdatePayload | null;
}

export interface AdminMedicineUpdatePayload {
  brand_name: string;
  category: MedicineCategory;
  jan_aushadhi_code?: string | null;
  manufacturer_name?: string | null;
  dosage_form?: string | null;
  route?: string | null;
  pack_size?: number | string | null;
  pack_unit?: string | null;
  pack_label?: string | null;
  is_discontinued: boolean;
  ingredients: AdminIngredientInput[];
}

export interface AdminDatasetImportResponse {
  batch: AdminDataImportBatch;
  dataset_format: ImportDatasetFormat;
  duplicate_count: number;
  invalid_row_count: number;
  prices_verification_status: string;
  sample_errors: string[];
}
