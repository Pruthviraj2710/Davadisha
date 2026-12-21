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
import { useLanguage } from "@/i18n";
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  formatLocalizedNumber,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import type { AdminMedicinesParams } from "@/lib/api";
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
  const { intlLocale, t } = useLanguage();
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
                  ? t("adminCatalog.catalogTitle")
                  : t("adminCatalog.pricingTitle")}
              </h2>
              <p className="text-xs text-slate-600">
                {mode === "catalog"
                  ? t("adminCatalog.catalogDesc")
                  : t("adminCatalog.pricingDesc")}
              </p>
            </div>
            <Button type="button" onClick={onOpenCreate}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {t("adminCatalog.addMedicine")}
            </Button>
          </div>

          <search>
            <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
              <div className="space-y-1 lg:col-span-2">
                <label htmlFor={searchInputId} className="block text-xs font-medium text-slate-700">
                  {t("adminCatalog.searchLabel")}
                </label>
                <Input
                  id={searchInputId}
                  type="search"
                  value={draftQ}
                  onChange={(e) => setDraftQ(e.target.value)}
                  placeholder={t("adminCatalog.searchPlaceholder")}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={categorySelectId} className="block text-xs font-medium text-slate-700">
                  {t("adminCatalog.categoryLabel")}
                </label>
                <select
                  id={categorySelectId}
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value)}
                  className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">{t("adminCatalog.allCategories")}</option>
                  <option value="branded">{t("category.branded")}</option>
                  <option value="generic">{t("category.generic")}</option>
                  <option value="jan_aushadhi">{t("category.jan_aushadhi_short")}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor={qualitySelectId} className="block text-xs font-medium text-slate-700">
                  {t("adminCatalog.qualityLabel")}
                </label>
                <select
                  id={qualitySelectId}
                  value={draftQuality}
                  onChange={(e) => setDraftQuality(e.target.value as AdminQualityFilter)}
                  className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">{t("adminCatalog.allRecords")}</option>
                  <option value="missing_composition">{t("adminCatalog.qMissingComposition")}</option>
                  <option value="missing_pack">{t("adminCatalog.qMissingPack")}</option>
                  <option value="unverified_price">{t("adminCatalog.qUnverifiedPrice")}</option>
                  <option value="pending_review_price">{t("adminCatalog.qPendingReviewPrice")}</option>
                  <option value="verified_price">{t("adminCatalog.qVerifiedPrice")}</option>
                  <option value="missing_price">{t("adminCatalog.qMissingPrice")}</option>
                  <option value="discontinued">{t("adminCatalog.qDiscontinued")}</option>
                </select>
              </div>

              {mode === "pricing" ? (
                <div className="space-y-1">
                  <label htmlFor={sourceInputId} className="block text-xs font-medium text-slate-700">
                    {t("adminCatalog.priceSourceLabel")}
                  </label>
                  <Input
                    id={sourceInputId}
                    value={draftSource}
                    onChange={(e) => setDraftSource(e.target.value)}
                    placeholder={t("adminCatalog.priceSourcePlaceholder")}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor={verificationSelectId} className="block text-xs font-medium text-slate-700">
                    {t("adminCatalog.priceStatusLabel")}
                  </label>
                  <select
                    id={verificationSelectId}
                    value={draftVerification}
                    onChange={(e) => setDraftVerification(e.target.value as VerificationStatus | "")}
                    className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">{t("adminCatalog.anyStatus")}</option>
                    <option value="verified">{t("verification.verified")}</option>
                    <option value="pending_review">{t("verification.pending_review")}</option>
                    <option value="unverified">{t("verification.unverified")}</option>
                    <option value="deprecated">{t("verification.deprecated")}</option>
                  </select>
                </div>
              )}

              <Button type="submit" className="min-h-[44px]">
                <Search className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {t("adminCatalog.applyFilter")}
              </Button>
            </form>
          </search>
        </CardContent>
      </Card>

      {loading && <LoadingCardGrid count={4} />}

      {!loading && Boolean(error) && (
        <ErrorStateCard
          title={t("adminCatalog.errorTitle")}
          error={error ? getLocalizedApiErrorMessage(error, t) : error}
          onRetry={onRetry}
        />
      )}

      {!loading && !error && data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="tabular-nums">
              {t("adminCatalog.showingPrefix")}{" "}
              <strong>{formatLocalizedNumber(data.items.length, intlLocale)}</strong>{" "}
              {t("adminCatalog.showingOf")}{" "}
              <strong>{formatLocalizedNumber(data.total, intlLocale)}</strong>{" "}
              {t("adminCatalog.showingMatchingSuffix")}
            </span>
            <span className="tabular-nums">
              {t("common.pageOf", {
                page: formatLocalizedNumber(currentPage, intlLocale),
                total: formatLocalizedNumber(totalPages, intlLocale),
              })}
            </span>
          </div>

          {data.items.length === 0 ? (
            <EmptyStateCard
              title={t("adminCatalog.emptyTitle")}
              description={t("adminCatalog.emptyDesc")}
              actionLabel={t("common.resetFilters")}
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
                    {t("adminCatalog.tableCaption")}
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("adminCatalog.colMedMfg")}</TableHead>
                      <TableHead>{t("adminCatalog.colCompQuality")}</TableHead>
                      <TableHead>{t("adminCatalog.colFormPack")}</TableHead>
                      <TableHead>{t("adminCatalog.colPriceProv")}</TableHead>
                      <TableHead>{t("adminCatalog.colActions")}</TableHead>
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
                            {med.is_discontinued && <Badge variant="amber">{t("common.discontinued")}</Badge>}
                          </div>
                          <p className="text-xs text-slate-600">
                            ID #{med.id} &middot; {med.manufacturer_name || t("common.manufacturerUnavailable")}
                          </p>
                        </TableCell>

                        <TableCell className="max-w-xs space-y-1 text-xs">
                          <p className="text-slate-800">{med.composition_summary || t("adminCatalog.noCompRecorded")}</p>
                          {med.has_complete_composition ? (
                            <span className="inline-flex items-center gap-1 text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {t("adminCatalog.completeHash")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              {med.composition_issue || t("adminCatalog.incompleteComp")}
                            </span>
                          )}
                        </TableCell>

                        <TableCell className="text-xs text-slate-700">
                          <div>{med.dosage_form || t("adminCatalog.formMissing")}</div>
                          <div className="text-slate-500">{med.pack_label || t("adminCatalog.packMissing")}</div>
                        </TableCell>

                        <TableCell className="space-y-1 text-xs">
                          {med.current_price ? (
                            <>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold tabular-nums text-slate-900">
                                  {formatLocalizedCurrency(
                                    med.current_price.selling_price ?? med.current_price.mrp,
                                    med.current_price.currency,
                                    intlLocale,
                                    t("common.unavailable")
                                  )}
                                </span>
                                {med.current_price.verified ? (
                                  <Badge variant="emerald">{t("common.verified")}</Badge>
                                ) : (
                                  <Badge variant="amber">
                                    {getLocalizedVerificationLabel(
                                      med.current_price.verification_status,
                                      t,
                                      t("common.unverified")
                                    )}
                                  </Badge>
                                )}
                              </div>
                              <div className="text-slate-600">{med.current_price.source}</div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                <span>
                                  {formatLocalizedDate(
                                    med.current_price.last_updated,
                                    intlLocale,
                                    t("common.dateUnavailable")
                                  )}
                                </span>
                                {med.current_price.source_url && (
                                  <a
                                    href={med.current_price.source_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-emerald-800 underline"
                                  >
                                    {t("adminCatalog.sourceLink")} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-500">{t("common.priceUnavailable")}</span>
                          )}
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" size="sm" onClick={() => onOpenEdit(med)}>
                              <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                              {t("adminCatalog.edit")}
                            </Button>
                            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenPriceUpdate(med)}>
                              <IndianRupee className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                              {t("adminCatalog.priceBtn")}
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
                          <Badge variant="emerald">{t("common.verifiedPrice")}</Badge>
                        ) : (
                          <Badge variant="amber">
                            {med.current_price?.verification_status
                              ? getLocalizedVerificationLabel(
                                  med.current_price.verification_status,
                                  t,
                                  t("common.unverified")
                                )
                              : t("common.noPrice")}
                          </Badge>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{med.brand_name}</p>
                        <p className="text-slate-600">
                          {med.manufacturer_name || t("common.manufacturerUnavailable")}
                        </p>
                      </div>
                      <p className="text-slate-800">{med.composition_summary || t("adminCatalog.noCompRecorded")}</p>
                      {!med.has_complete_composition && (
                        <p className="font-medium text-amber-800">
                          {med.composition_issue || t("adminCatalog.incompleteComp")}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button type="button" variant="outline" size="sm" className="flex-1" onClick={() => onOpenEdit(med)}>
                          {t("adminCatalog.editRecord")}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="flex-1"
                          onClick={() => onOpenPriceUpdate(med)}
                        >
                          {t("adminCatalog.updatePriceBtn")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => onChangeParams({ ...params, page: currentPage - 1 })}
                >
                  {t("common.previous")}
                </Button>
                <span className="text-xs text-slate-600 tabular-nums">
                  {t("common.pageOf", {
                    page: formatLocalizedNumber(currentPage, intlLocale),
                    total: formatLocalizedNumber(totalPages, intlLocale),
                  })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => onChangeParams({ ...params, page: currentPage + 1 })}
                >
                  {t("common.next")}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
