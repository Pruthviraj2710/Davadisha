import { AlertTriangle, CheckCircle2, Edit3, ExternalLink, IndianRupee, Plus, Search } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";

import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminMedicinesParams } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import type { AdminMedicineListResponse, AdminMedicineRow, AdminQualityFilter, VerificationStatus } from "@/types/medicine";

export function AdminCatalogTab({
  mode,
  data,
  loading,
  error,
  params,
  onChangeParams,
  onRetry,
  onOpenCreate,
  onOpenEdit,
  onOpenPriceUpdate,
}: {
  mode: "catalog" | "pricing";
  data: AdminMedicineListResponse | null;
  loading: boolean;
  error: unknown;
  params: AdminMedicinesParams;
  onChangeParams: (next: AdminMedicinesParams) => void;
  onRetry: () => void;
  onOpenCreate: () => void;
  onOpenEdit: (med: AdminMedicineRow) => void;
  onOpenPriceUpdate: (med: AdminMedicineRow) => void;
}) {
  const searchInputId = useId();
  const categorySelectId = useId();
  const qualitySelectId = useId();
  const verificationSelectId = useId();
  const sourceInputId = useId();
  const tableCaptionId = useId();

  const [draftQ, setDraftQ] = useState(params.q ?? "");
  const [draftCategory, setDraftCategory] = useState(params.category ?? "all");
  const [draftQuality, setDraftQuality] = useState<AdminQualityFilter>(params.qualityFilter ?? "all");
  const [draftVerification, setDraftVerification] = useState<VerificationStatus | "">(params.verificationStatus ?? "");
  const [draftSource, setDraftSource] = useState(params.source ?? "");

  useEffect(() => {
    setDraftQ(params.q ?? "");
    setDraftCategory(params.category ?? "all");
    setDraftQuality(params.qualityFilter ?? "all");
    setDraftVerification(params.verificationStatus ?? "");
    setDraftSource(params.source ?? "");
  }, [params]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onChangeParams({
      q: draftQ,
      category: draftCategory,
      qualityFilter: draftQuality,
      verificationStatus: draftVerification,
      source: draftSource,
      page: 1,
      limit: params.limit ?? 20,
    });
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const currentPage = params.page ?? 1;

  return (
    <div className="space-y-6">
      {/* Search, Quality Filters & Add CTA */}
      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {mode === "catalog"
                  ? "Medicine Catalog & Composition Review"
                  : "Price Verification & Source Audit"}
              </h2>
              <p className="text-xs text-slate-600">
                {mode === "catalog"
                  ? "Search medicines, identify missing or uncertain compositions, and add or edit catalog records."
                  : "Review price sources, verification statuses, and last-updated timestamps before confirming prices."}
              </p>
            </div>
            <Button type="button" onClick={onOpenCreate}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add Medicine
            </Button>
          </div>

          <search>
            <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
              <div className="space-y-1 lg:col-span-2">
                <label htmlFor={searchInputId} className="block text-xs font-medium text-slate-700">
                  Search brand, salt, PMBI code, or ID
                </label>
                <Input
                  id={searchInputId}
                  type="search"
                  value={draftQ}
                  onChange={(e) => setDraftQ(e.target.value)}
                  placeholder="e.g., Dolo, Paracetamol, 5916..."
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={categorySelectId} className="block text-xs font-medium text-slate-700">
                  Category
                </label>
                <select
                  id={categorySelectId}
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value)}
                  className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">All categories</option>
                  <option value="branded">Branded</option>
                  <option value="generic">Generic</option>
                  <option value="jan_aushadhi">Jan Aushadhi</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor={qualitySelectId} className="block text-xs font-medium text-slate-700">
                  Data-Quality Queue
                </label>
                <select
                  id={qualitySelectId}
                  value={draftQuality}
                  onChange={(e) => setDraftQuality(e.target.value as AdminQualityFilter)}
                  className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">All records</option>
                  <option value="missing_composition">Missing composition</option>
                  <option value="missing_pack">Missing pack size/unit</option>
                  <option value="unverified_price">Unverified price</option>
                  <option value="pending_review_price">Pending review price</option>
                  <option value="verified_price">Verified price</option>
                  <option value="missing_price">Missing active price</option>
                  <option value="discontinued">Discontinued</option>
                </select>
              </div>

              {mode === "pricing" ? (
                <div className="space-y-1">
                  <label htmlFor={sourceInputId} className="block text-xs font-medium text-slate-700">
                    Price Source
                  </label>
                  <Input
                    id={sourceInputId}
                    value={draftSource}
                    onChange={(e) => setDraftSource(e.target.value)}
                    placeholder="PMBI / 1mg..."
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor={verificationSelectId} className="block text-xs font-medium text-slate-700">
                    Price Status
                  </label>
                  <select
                    id={verificationSelectId}
                    value={draftVerification}
                    onChange={(e) => setDraftVerification(e.target.value as VerificationStatus | "")}
                    className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Any status</option>
                    <option value="verified">verified</option>
                    <option value="pending_review">pending_review</option>
                    <option value="unverified">unverified</option>
                    <option value="deprecated">deprecated</option>
                  </select>
                </div>
              )}

              <Button type="submit" className="min-h-[44px]">
                <Search className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Apply Filter
              </Button>
            </form>
          </search>
        </CardContent>
      </Card>

      {loading && <LoadingCardGrid count={4} />}

      {!loading && Boolean(error) && (
        <ErrorStateCard title="Unable to load admin medicine records" error={error} onRetry={onRetry} />
      )}

      {!loading && !error && data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="tabular-nums">
              Showing <strong>{data.items.length}</strong> of{" "}
              <strong>{data.total.toLocaleString("en-IN")}</strong> matching medicines
            </span>
            <span className="tabular-nums">
              Page {currentPage} of {totalPages.toLocaleString("en-IN")}
            </span>
          </div>

          {data.items.length === 0 ? (
            <EmptyStateCard
              title="No medicines match these filters"
              description="Adjust the search query, category, or data-quality queue filter to browse records."
              actionLabel="Reset filters"
              onAction={() => {
                setDraftQ("");
                setDraftCategory("all");
                setDraftQuality("all");
                setDraftVerification("");
                setDraftSource("");
                onChangeParams({ page: 1, limit: params.limit ?? 20 });
              }}
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={tableCaptionId}
                className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block"
              >
                <Table>
                  <caption id={tableCaptionId} className="sr-only">
                    Admin medicine management and verification table
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Medicine &amp; Manufacturer</TableHead>
                      <TableHead>Composition &amp; Quality</TableHead>
                      <TableHead>Form &amp; Pack</TableHead>
                      <TableHead>Price &amp; Provenance</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((med) => (
                      <TableRow key={med.id}>
                        <TableCell className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/medicines/${med.id}`}
                              className="font-semibold text-slate-900 hover:text-emerald-800 hover:underline"
                            >
                              {med.brand_name}
                            </Link>
                            <CategoryBadge category={med.category} />
                            {med.is_discontinued && <Badge variant="amber">Discontinued</Badge>}
                          </div>
                          <p className="text-xs text-slate-600">
                            ID #{med.id} &middot; {med.manufacturer_name || "Manufacturer unavailable"}
                          </p>
                        </TableCell>

                        <TableCell className="max-w-xs space-y-1 text-xs">
                          <p className="text-slate-800">{med.composition_summary || "No composition recorded"}</p>
                          {med.has_complete_composition ? (
                            <span className="inline-flex items-center gap-1 text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Complete hash
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              {med.composition_issue || "Incomplete composition"}
                            </span>
                          )}
                        </TableCell>

                        <TableCell className="text-xs text-slate-700">
                          <div>{med.dosage_form || "Form missing"}</div>
                          <div className="text-slate-500">{med.pack_label || "Pack info missing"}</div>
                        </TableCell>

                        <TableCell className="space-y-1 text-xs">
                          {med.current_price ? (
                            <>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold tabular-nums text-slate-900">
                                  {formatCurrency(
                                    med.current_price.selling_price ?? med.current_price.mrp,
                                    med.current_price.currency
                                  )}
                                </span>
                                {med.current_price.verified ? (
                                  <Badge variant="emerald">Verified</Badge>
                                ) : (
                                  <Badge variant="amber">{med.current_price.verification_status}</Badge>
                                )}
                              </div>
                              <div className="text-slate-600">{med.current_price.source}</div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                <span>{formatDate(med.current_price.last_updated)}</span>
                                {med.current_price.source_url && (
                                  <a
                                    href={med.current_price.source_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-emerald-800 underline"
                                  >
                                    Source <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-500">Price unavailable</span>
                          )}
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" size="sm" onClick={() => onOpenEdit(med)}>
                              <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenPriceUpdate(med)}>
                              <IndianRupee className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                              Price
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="grid gap-4 md:hidden">
                {data.items.map((med) => (
                  <Card key={med.id}>
                    <CardContent className="space-y-3 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CategoryBadge category={med.category} />
                        {med.current_price?.verified ? (
                          <Badge variant="emerald">Verified Price</Badge>
                        ) : (
                          <Badge variant="amber">{med.current_price?.verification_status || "No Price"}</Badge>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{med.brand_name}</p>
                        <p className="text-slate-600">{med.manufacturer_name || "Manufacturer unavailable"}</p>
                      </div>
                      <p className="text-slate-800">{med.composition_summary || "No composition recorded"}</p>
                      {!med.has_complete_composition && (
                        <p className="font-medium text-amber-800">
                          {med.composition_issue || "Incomplete composition"}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button type="button" variant="outline" size="sm" className="flex-1" onClick={() => onOpenEdit(med)}>
                          Edit Record
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="flex-1"
                          onClick={() => onOpenPriceUpdate(med)}
                        >
                          Update Price
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => onChangeParams({ ...params, page: currentPage - 1 })}
                >
                  Previous
                </Button>
                <span className="text-xs text-slate-600 tabular-nums">
                  Page {currentPage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => onChangeParams({ ...params, page: currentPage + 1 })}
                >
                  Next
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
