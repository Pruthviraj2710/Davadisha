import type {
  AdminDataImportBatch,
  AdminDatasetImportResponse,
  AdminMedicineCreatePayload,
  AdminMedicineDetail,
  AdminMedicineListResponse,
  AdminMedicineUpdatePayload,
  AdminOverviewResponse,
  AdminPriceUpdatePayload,
  AdminQualityFilter,
  AuthUser,
  HealthResponse,
  ImportDatasetFormat,
  LoginTokenResponse,
  MedicineComparisonResponse,
  MedicineDetailResponse,
  MedicineSearchResponse,
  MedicineSuggestionsResponse,
  PopularCategoryItem,
  PrescriptionMatchResponse,
  PrescriptionUploadResponse,
  SavedComparisonRecord,
  SavingsDashboardResponse,
  VerificationStatus,
} from "@/types/medicine";

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const RAW_PREFIX = import.meta.env.VITE_API_PREFIX ?? "/api/v1";
const API_PREFIX = RAW_PREFIX.startsWith("/") ? RAW_PREFIX.replace(/\/+$/, "") : `/${RAW_PREFIX.replace(/\/+$/, "")}`;

export const API_CONFIG = {
  baseUrl: RAW_BASE_URL,
  prefix: API_PREFIX,
  apiRoot: `${RAW_BASE_URL}${API_PREFIX}`,
};

export class ApiError extends Error {
  status: number;
  endpoint: string;

  constructor(message: string, status: number, endpoint: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.endpoint = endpoint;
  }
}

function isAbortException(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (err && typeof err === "object" && "name" in err) {
    return (err as { name?: unknown }).name === "AbortError";
  }
  return false;
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const url = `${API_CONFIG.apiRoot}${path.startsWith("/") ? path : `/${path}`}`;

  // Yield one microtask so React StrictMode double-mount cleanup aborts before opening duplicate HTTP/DB requests.
  await Promise.resolve();
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      });
      break;
    } catch (err) {
      if (isAbortException(err, signal)) {
        throw err;
      }
      if (attempt === 0) {
        await delayWithSignal(250, signal);
        continue;
      }
      throw new ApiError(
        `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
        0,
        url
      );
    }
  }

  if (!response) {
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    let detail = response.statusText || "Request failed";
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) {
        detail = body.detail;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health", signal);
}

const CATEGORIES_CACHE_TTL_MS = 120_000;
let cachedPopularCategories: { categories: PopularCategoryItem[] } | null = null;
let cachedPopularCategoriesExpiresAt = 0;

export async function fetchPopularCategories(
  signal?: AbortSignal,
  forceRefresh = false
): Promise<{ categories: PopularCategoryItem[] }> {
  if (!forceRefresh && cachedPopularCategories && Date.now() < cachedPopularCategoriesExpiresAt) {
    return cachedPopularCategories;
  }
  const result = await requestJson<{ categories: PopularCategoryItem[] }>("/medicines/categories", signal);
  cachedPopularCategories = result;
  cachedPopularCategoriesExpiresAt = Date.now() + CATEGORIES_CACHE_TTL_MS;
  return result;
}

export interface SearchMedicinesParams {
  query: string;
  category?: string;
  dosageForm?: string;
  page?: number;
  limit?: number;
}

export function searchMedicines(
  params: SearchMedicinesParams,
  signal?: AbortSignal
): Promise<MedicineSearchResponse> {
  const search = new URLSearchParams();
  if (params.query.trim()) {
    search.set("q", params.query.trim());
  }
  if (params.category && params.category !== "all") {
    search.set("category", params.category);
  }
  if (params.dosageForm && params.dosageForm !== "all") {
    search.set("dosage_form", params.dosageForm);
  }
  search.set("page", String(params.page ?? 1));
  search.set("limit", String(params.limit ?? 20));
  return requestJson<MedicineSearchResponse>(`/medicines/search?${search.toString()}`, signal);
}

export function fetchMedicineSuggestions(
  query: string,
  limit = 8,
  signal?: AbortSignal
): Promise<MedicineSuggestionsResponse> {
  const search = new URLSearchParams();
  search.set("q", query.trim());
  search.set("limit", String(Math.min(Math.max(limit, 1), 8)));
  return requestJson<MedicineSuggestionsResponse>(`/medicines/suggestions?${search.toString()}`, signal);
}

export function fetchMedicineDetail(
  medicineId: string,
  signal?: AbortSignal
): Promise<MedicineDetailResponse> {
  return requestJson<MedicineDetailResponse>(`/medicines/${encodeURIComponent(medicineId)}`, signal);
}

export interface MedicineComparisonOptions {
  limitPerGroup?: number;
  offset?: number;
  includeNonExact?: boolean;
}

export function fetchMedicineComparison(
  medicineId: string,
  includeDiscontinued = false,
  signal?: AbortSignal,
  options: MedicineComparisonOptions = {}
): Promise<MedicineComparisonResponse> {
  const search = new URLSearchParams();
  if (includeDiscontinued) {
    search.set("include_discontinued", "true");
  }
  search.set("limit_per_group", String(options.limitPerGroup ?? 10));
  if ((options.offset ?? 0) > 0) {
    search.set("offset", String(options.offset));
  }
  if (options.includeNonExact === false) {
    search.set("include_non_exact", "false");
  }
  const query = search.toString();
  return requestJson<MedicineComparisonResponse>(
    `/medicines/${encodeURIComponent(medicineId)}/alternatives${query ? `?${query}` : ""}`,
    signal
  );
}

export function uploadPrescriptionFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<PrescriptionUploadResponse> {
  const url = `${API_CONFIG.apiRoot}/prescriptions/upload`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/json");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        // Ignore non-JSON body
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as PrescriptionUploadResponse);
        return;
      }

      const detail =
        parsed && typeof parsed === "object" && "detail" in parsed && typeof (parsed as { detail?: unknown }).detail === "string"
          ? (parsed as { detail: string }).detail
          : xhr.statusText || "Prescription upload failed.";
      reject(new ApiError(detail, xhr.status, url));
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
          0,
          url
        )
      );
    };

    const formData = new FormData();
    formData.append("file", file);
    xhr.send(formData);
  });
}

export async function rematchPrescriptionNames(
  names: string[],
  signal?: AbortSignal
): Promise<PrescriptionMatchResponse> {
  const url = `${API_CONFIG.apiRoot}/prescriptions/match`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ names }),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    let detail = response.statusText || "Failed to match medicine names";
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) {
        detail = body.detail;
      }
    } catch {
      // Ignore non-JSON body
    }
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as PrescriptionMatchResponse;
}

export interface SavingsDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  medicine?: string;
  verifiedAlternativeOnly?: boolean;
  limit?: number;
}

export function fetchSavingsDashboard(
  filters: SavingsDashboardFilters = {},
  token: string,
  signal?: AbortSignal
): Promise<SavingsDashboardResponse> {
  const search = new URLSearchParams();
  if (filters.dateFrom) {
    search.set("date_from", filters.dateFrom);
  }
  if (filters.dateTo) {
    search.set("date_to", filters.dateTo);
  }
  if (filters.medicine && filters.medicine.trim()) {
    search.set("medicine", filters.medicine.trim());
  }
  if (filters.verifiedAlternativeOnly) {
    search.set("verified_alternative_only", "true");
  }
  if (filters.limit) {
    search.set("limit", String(filters.limit));
  }
  const qs = search.toString();
  return authorizedJsonRequest<SavingsDashboardResponse>(`/savings/dashboard${qs ? `?${qs}` : ""}`, token, { signal });
}

export async function recordMedicineComparison(
  referenceMedicineId: number,
  alternativeMedicineId: number,
  token: string
): Promise<SavedComparisonRecord> {
  return authorizedJsonRequest<SavedComparisonRecord>("/savings/comparisons", token, {
    method: "POST",
    body: {
      reference_medicine_id: referenceMedicineId,
      alternative_medicine_id: alternativeMedicineId,
    },
  });
}

async function parseErrorDetail(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body?.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
    if (Array.isArray(body?.detail) && body.detail.length > 0) {
      const first = body.detail[0] as { msg?: string };
      if (first?.msg) return first.msg;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return response.statusText || fallback;
}

async function authorizedJsonRequest<T>(
  path: string,
  token: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT";
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const url = `${API_CONFIG.apiRoot}${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
  };
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: payload,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response, "Request failed.");
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as T;
}

export async function loginAccount(email: string, password: string): Promise<LoginTokenResponse> {
  const url = `${API_CONFIG.apiRoot}/auth/login`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response, "Authentication failed.");
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as LoginTokenResponse;
}

export async function registerAccount(
  name: string,
  email: string,
  password: string
): Promise<LoginTokenResponse> {
  const url = `${API_CONFIG.apiRoot}/auth/register`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name, email, password }),
    });
  } catch {
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response, "Registration failed.");
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as LoginTokenResponse;
}

export const loginAdmin = loginAccount;

export function fetchCurrentAuthUser(token: string, signal?: AbortSignal): Promise<AuthUser> {
  return authorizedJsonRequest<AuthUser>("/auth/me", token, { signal });
}

export function fetchAdminOverview(token: string, signal?: AbortSignal): Promise<AdminOverviewResponse> {
  return authorizedJsonRequest<AdminOverviewResponse>("/admin/overview", token, { signal });
}

export interface AdminMedicinesParams {
  q?: string;
  category?: string;
  qualityFilter?: AdminQualityFilter;
  verificationStatus?: VerificationStatus | "";
  source?: string;
  page?: number;
  limit?: number;
}

export function fetchAdminMedicines(
  token: string,
  params: AdminMedicinesParams = {},
  signal?: AbortSignal
): Promise<AdminMedicineListResponse> {
  const search = new URLSearchParams();
  if (params.q && params.q.trim()) {
    search.set("q", params.q.trim());
  }
  if (params.category && params.category !== "all") {
    search.set("category", params.category);
  }
  if (params.qualityFilter && params.qualityFilter !== "all") {
    search.set("quality_filter", params.qualityFilter);
  }
  if (params.verificationStatus) {
    search.set("verification_status", params.verificationStatus);
  }
  if (params.source && params.source.trim()) {
    search.set("source", params.source.trim());
  }
  search.set("page", String(params.page ?? 1));
  search.set("limit", String(params.limit ?? 20));
  return authorizedJsonRequest<AdminMedicineListResponse>(`/admin/medicines?${search.toString()}`, token, { signal });
}

export function fetchAdminMedicineDetail(
  token: string,
  medicineId: number,
  signal?: AbortSignal
): Promise<AdminMedicineDetail> {
  return authorizedJsonRequest<AdminMedicineDetail>(`/admin/medicines/${medicineId}`, token, { signal });
}

export function createAdminMedicine(
  token: string,
  payload: AdminMedicineCreatePayload
): Promise<AdminMedicineDetail> {
  return authorizedJsonRequest<AdminMedicineDetail>("/admin/medicines", token, {
    method: "POST",
    body: payload,
  });
}

export function updateAdminMedicine(
  token: string,
  medicineId: number,
  payload: AdminMedicineUpdatePayload
): Promise<AdminMedicineDetail> {
  return authorizedJsonRequest<AdminMedicineDetail>(`/admin/medicines/${medicineId}`, token, {
    method: "PATCH",
    body: payload,
  });
}

export function updateAdminMedicinePrice(
  token: string,
  medicineId: number,
  payload: AdminPriceUpdatePayload
): Promise<AdminMedicineDetail> {
  return authorizedJsonRequest<AdminMedicineDetail>(`/admin/medicines/${medicineId}/price`, token, {
    method: "PUT",
    body: payload,
  });
}

export function fetchAdminImportHistory(
  token: string,
  signal?: AbortSignal
): Promise<{ batches: AdminDataImportBatch[] }> {
  return authorizedJsonRequest<{ batches: AdminDataImportBatch[] }>("/admin/imports", token, { signal });
}

export async function uploadAdminDatasetImport(
  token: string,
  params: {
    file: File;
    datasetFormat: ImportDatasetFormat;
    sourceName: string;
    sourceUrl?: string;
    licence?: string;
  }
): Promise<AdminDatasetImportResponse> {
  const url = `${API_CONFIG.apiRoot}/admin/imports`;
  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("dataset_format", params.datasetFormat);
  formData.append("source_name", params.sourceName);
  if (params.sourceUrl?.trim()) {
    formData.append("source_url", params.sourceUrl.trim());
  }
  if (params.licence?.trim()) {
    formData.append("licence", params.licence.trim());
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });
  } catch {
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response, "Dataset import failed.");
    throw new ApiError(detail, response.status, url);
  }

  return (await response.json()) as AdminDatasetImportResponse;
}
