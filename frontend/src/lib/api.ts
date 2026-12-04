import type {
  HealthResponse,
  MedicineComparisonResponse,
  MedicineDetailResponse,
  MedicineSearchResponse,
  PopularCategoryItem,
  PrescriptionMatchResponse,
  PrescriptionUploadResponse,
  SavedComparisonRecord,
  SavingsDashboardResponse,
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

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const url = `${API_CONFIG.apiRoot}${path.startsWith("/") ? path : `/${path}`}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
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

export function fetchPopularCategories(signal?: AbortSignal): Promise<{ categories: PopularCategoryItem[] }> {
  return requestJson<{ categories: PopularCategoryItem[] }>("/medicines/categories", signal);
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

export function fetchMedicineDetail(
  medicineId: string,
  signal?: AbortSignal
): Promise<MedicineDetailResponse> {
  return requestJson<MedicineDetailResponse>(`/medicines/${encodeURIComponent(medicineId)}`, signal);
}

export function fetchMedicineComparison(
  medicineId: string,
  includeDiscontinued = false,
  signal?: AbortSignal
): Promise<MedicineComparisonResponse> {
  const query = includeDiscontinued ? "?include_discontinued=true" : "";
  return requestJson<MedicineComparisonResponse>(
    `/medicines/${encodeURIComponent(medicineId)}/alternatives${query}`,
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
  return requestJson<SavingsDashboardResponse>(`/savings/dashboard${qs ? `?${qs}` : ""}`, signal);
}

export async function recordMedicineComparison(
  referenceMedicineId: number,
  alternativeMedicineId: number
): Promise<SavedComparisonRecord> {
  const url = `${API_CONFIG.apiRoot}/savings/comparisons`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reference_medicine_id: referenceMedicineId,
        alternative_medicine_id: alternativeMedicineId,
      }),
    });
  } catch {
    throw new ApiError(
      `Unable to reach the backend API at ${API_CONFIG.baseUrl}. Verify the FastAPI server is running.`,
      0,
      url
    );
  }

  if (!response.ok) {
    let detail = response.statusText || "Failed to save comparison record.";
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

  return (await response.json()) as SavedComparisonRecord;
}
