import {
  BadgeIndianRupee,
  CheckCircle2,
  FileUp,
  Filter,
  Info,
  Pill,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { CostSummaryCard, MonthlySavingsChart } from "@/components/savings/SavingsCharts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { fetchSavingsDashboard, type SavingsDashboardFilters } from "@/lib/api";
import { formatPercentage } from "@/lib/format";
import type { SavingsDashboardResponse } from "@/types/medicine";

export function SavingsDashboardPage() {
  const { intlLocale, t } = useLanguage();
  const dateFromId = useId();
  const dateToId = useId();
  const medicineInputId = useId();
  const medicineListId = useId();
  const verifiedOnlyId = useId();
  const dateErrorId = useId();
  const historyCaptionId = useId();

  const [draftDateFrom, setDraftDateFrom] = useState("");
  const [draftDateTo, setDraftDateTo] = useState("");
  const [draftMedicine, setDraftMedicine] = useState("");
  const [draftVerifiedOnly, setDraftVerifiedOnly] = useState(false);
  const [dateValidationError, setDateValidationError] = useState<string | null>(null);

  const [appliedFilters, setAppliedFilters] = useState<SavingsDashboardFilters>({});
  const [data, setData] = useState<SavingsDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadDashboard = (filters: SavingsDashboardFilters, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    fetchSavingsDashboard(filters, signal)
      .then((res) => setData(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    document.title = t("savingsPage.pageTitle");
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(appliedFilters, controller.signal);
    return () => controller.abort();
  }, [appliedFilters]);

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftDateFrom && draftDateTo && draftDateFrom > draftDateTo) {
      setDateValidationError(t("savingsPage.invalidDateRange"));
      return;
    }
    setDateValidationError(null);
    setAppliedFilters({
      dateFrom: draftDateFrom || undefined,
      dateTo: draftDateTo || undefined,
      medicine: draftMedicine.trim() || undefined,
      verifiedAlternativeOnly: draftVerifiedOnly,
    });
  };

  const handleResetFilters = () => {
    setDraftDateFrom("");
    setDraftDateTo("");
    setDraftMedicine("");
    setDraftVerifiedOnly(false);
    setDateValidationError(null);
    setAppliedFilters({});
  };

  const hasActiveFilters = Boolean(
    appliedFilters.dateFrom ||
      appliedFilters.dateTo ||
      appliedFilters.medicine ||
      appliedFilters.verifiedAlternativeOnly
  );

  const currency = data?.cost_summary.currency ?? "INR";

  return (
    <PageLayout>
      <div className="space-y-8">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("savingsPage.badge")}</span>
            </div>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {t("savingsPage.heading")}
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              {t("savingsPage.subheading")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/search"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>{t("savingsPage.compareMedicineCta")}</span>
            </Link>
            <Link
              to="/prescription"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>{t("savingsPage.uploadPrescriptionCta")}</span>
            </Link>
          </div>
        </div>

        {/* Filter Controls */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Filter className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("savingsPage.filterTitle")}</span>
            </CardTitle>
            <CardDescription>
              {t("savingsPage.filterDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <search>
              <form
                onSubmit={handleApplyFilters}
                aria-label={t("savingsPage.filterFormAria")}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              >
                <div className="space-y-1.5">
                  <label htmlFor={dateFromId} className="block text-xs font-medium text-slate-700">
                    {t("savingsPage.fromDate")}
                  </label>
                  <Input
                    id={dateFromId}
                    name="date_from"
                    type="date"
                    value={draftDateFrom}
                    aria-invalid={dateValidationError ? "true" : undefined}
                    aria-describedby={dateValidationError ? dateErrorId : undefined}
                    onChange={(e) => {
                      setDraftDateFrom(e.target.value);
                      if (dateValidationError) setDateValidationError(null);
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor={dateToId} className="block text-xs font-medium text-slate-700">
                    {t("savingsPage.toDate")}
                  </label>
                  <Input
                    id={dateToId}
                    name="date_to"
                    type="date"
                    value={draftDateTo}
                    aria-invalid={dateValidationError ? "true" : undefined}
                    aria-describedby={dateValidationError ? dateErrorId : undefined}
                    onChange={(e) => {
                      setDraftDateTo(e.target.value);
                      if (dateValidationError) setDateValidationError(null);
                    }}
                  />
                </div>

                <div className="space-y-1.5 lg:col-span-2">
                  <label htmlFor={medicineInputId} className="block text-xs font-medium text-slate-700">
                    {t("savingsPage.medicineName")}
                  </label>
                  <Input
                    id={medicineInputId}
                    name="medicine"
                    type="search"
                    list={medicineListId}
                    value={draftMedicine}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t("savingsPage.medicinePlaceholder")}
                    onChange={(e) => setDraftMedicine(e.target.value)}
                  />
                  <datalist id={medicineListId}>
                    {(data?.available_medicines ?? []).map((opt) => (
                      <option key={opt.medicine_id} value={opt.brand_name} />
                    ))}
                  </datalist>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" className="min-h-[44px] flex-1">
                    {t("savingsPage.applyFilters")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleResetFilters}
                    disabled={!hasActiveFilters && !draftDateFrom && !draftDateTo && !draftMedicine && !draftVerifiedOnly}
                    aria-label={t("savingsPage.resetAria")}
                    className="min-h-[44px]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>

                <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-5">
                  <input
                    id={verifiedOnlyId}
                    name="verified_alternative_only"
                    type="checkbox"
                    checked={draftVerifiedOnly}
                    onChange={(e) => setDraftVerifiedOnly(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                  />
                  <label htmlFor={verifiedOnlyId} className="text-xs font-medium text-slate-700">
                    {t("savingsPage.verifiedOnlyLabel")}
                  </label>
                </div>
              </form>
            </search>

            {dateValidationError && (
              <p id={dateErrorId} role="alert" className="mt-2 text-xs font-medium text-red-700">
                {dateValidationError}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Loading State */}
        {loading && <LoadingCardGrid count={4} />}

        {/* Error State */}
        {!loading && Boolean(error) && (
          <ErrorStateCard
            title={t("savingsPage.errorTitle")}
            error={error ? getLocalizedApiErrorMessage(error, t) : error}
            onRetry={() => loadDashboard(appliedFilters)}
          />
        )}

        {/* Loaded State */}
        {!loading && !error && data && (
          <div className="space-y-8">
            {!data.has_any_history ? (
              /* Clear Empty State when no comparison history exists */
              <Card className="border-dashed">
                <CardContent className="flex flex-col items-center justify-center gap-4 px-6 py-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <BadgeIndianRupee className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="max-w-lg space-y-2">
                    <h2 className="text-lg font-semibold text-slate-900">{t("savingsPage.noHistoryTitle")}</h2>
                    <p className="text-sm leading-relaxed text-slate-600">
                      {t("savingsPage.noHistoryDescBefore")}{" "}
                      <strong>{t("savingsPage.noHistoryDescBold")}</strong>{" "}
                      {t("savingsPage.noHistoryDescAfter")}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3 pt-1">
                    <Link
                      to="/search"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800"
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>{t("savingsPage.searchToCompareCta")}</span>
                    </Link>
                    <Link
                      to="/prescription"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <FileUp className="h-4 w-4" aria-hidden="true" />
                      <span>{t("savingsPage.uploadPrescriptionCta")}</span>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* KPI Summary Row */}
                <section aria-labelledby="kpi-summary-heading" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <h2 id="kpi-summary-heading" className="sr-only">
                    {t("savingsPage.kpiAria")}
                  </h2>

                  <Card className="border-emerald-200 bg-emerald-50/40">
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-900">
                        <BadgeIndianRupee className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>{t("savingsPage.totalSavingsLabel")}</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-emerald-900">
                        {formatLocalizedCurrency(
                          data.total_estimated_savings,
                          currency,
                          intlLocale,
                          t("common.unavailable")
                        )}
                      </p>
                      <p className="text-xs text-slate-700">
                        {data.total_comparisons === 1
                          ? t("savingsPage.totalSavingsDescSingle", {
                              count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                            })
                          : t("savingsPage.totalSavingsDescPlural", {
                              count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                            })}
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <Pill className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>{t("savingsPage.totalComparedLabel")}</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-slate-900">
                        {formatLocalizedNumber(data.total_medicines_compared, intlLocale)}
                      </p>
                      <p className="text-xs text-slate-600">
                        {data.total_comparisons === 1
                          ? t("savingsPage.totalComparedDescSingle", {
                              count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                            })
                          : t("savingsPage.totalComparedDescPlural", {
                              count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                            })}
                      </p>
                    </CardContent>
                  </Card>

                  <Card className="sm:col-span-2 lg:col-span-1">
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>{t("savingsPage.verifiedCoverageLabel")}</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-slate-900">
                        {formatLocalizedNumber(data.verified_alternative_comparisons, intlLocale)} /{" "}
                        {formatLocalizedNumber(data.total_comparisons, intlLocale)}
                      </p>
                      <p className="text-xs text-slate-600">
                        {data.cost_summary.average_savings_percentage !== null
                          ? t("savingsPage.avgReduction", {
                              pct: formatPercentage(data.cost_summary.average_savings_percentage),
                            })
                          : t("savingsPage.noCostInRange")}
                      </p>
                    </CardContent>
                  </Card>
                </section>

                {/* Filtered Empty Check */}
                {data.total_comparisons === 0 ? (
                  <Card className="border-dashed">
                    <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                      <h2 className="text-base font-semibold text-slate-900">{t("savingsPage.filteredEmptyTitle")}</h2>
                      <p className="max-w-md text-sm text-slate-600">
                        {t("savingsPage.filteredEmptyDesc")}
                      </p>
                      <Button type="button" variant="secondary" onClick={handleResetFilters}>
                        {t("common.resetFiltersTitle")}
                      </Button>
                    </CardContent>
                  </Card>
                ) : (
                  <>
                    {/* Cost Summary + Monthly Chart */}
                    <section aria-label={t("savingsPage.chartsAria")} className="grid gap-6 lg:grid-cols-2">
                      <CostSummaryCard summary={data.cost_summary} totalComparisons={data.total_comparisons} />
                      <MonthlySavingsChart buckets={data.monthly_savings} currency={currency} />
                    </section>

                    {/* Recent Comparison History */}
                    <section aria-labelledby="recent-history-heading" className="space-y-4">
                      <div>
                        <h2 id="recent-history-heading" className="text-xl font-bold text-slate-900">
                          {t("savingsPage.recentHistoryTitle")}
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">
                          {t("savingsPage.recentHistoryDesc")}
                        </p>
                      </div>

                      {/* Desktop Table */}
                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby={historyCaptionId}
                        className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block"
                      >
                        <Table>
                          <caption id={historyCaptionId} className="sr-only">
                            {t("savingsPage.historyCaption")}
                          </caption>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t("savingsPage.colDate")}</TableHead>
                              <TableHead>{t("savingsPage.colOriginalMedicine")}</TableHead>
                              <TableHead>{t("savingsPage.colSelectedAlternative")}</TableHead>
                              <TableHead>{t("savingsPage.colOrigVsAlt")}</TableHead>
                              <TableHead>{t("savingsPage.colEstimatedSavings")}</TableHead>
                              <TableHead>{t("savingsPage.colSources")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.recent_comparisons.map((rec) => (
                              <TableRow key={rec.id}>
                                <TableCell className="whitespace-nowrap text-xs text-slate-600">
                                  <div>
                                    {formatLocalizedDate(rec.compared_at, intlLocale, t("common.dateUnavailable"))}
                                  </div>
                                  <Link
                                    to={`/medicines/${rec.original_medicine.medicine_id}/compare`}
                                    className="mt-1 inline-block text-emerald-800 underline hover:text-emerald-950"
                                  >
                                    {t("savingsPage.reopenCompare")}
                                  </Link>
                                </TableCell>

                                <TableCell className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Link
                                      to={`/medicines/${rec.original_medicine.medicine_id}`}
                                      className="font-semibold text-slate-900 hover:text-emerald-800 hover:underline"
                                    >
                                      {rec.original_medicine.brand_name}
                                    </Link>
                                    <CategoryBadge category={rec.original_medicine.category} />
                                  </div>
                                  <p className="text-xs text-slate-500">
                                    {rec.original_medicine.pack_label || t("savingsPage.packDetails")} &middot;{" "}
                                    {formatLocalizedCurrency(
                                      rec.original_medicine.unit_price,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable"),
                                      4
                                    )}{" "}
                                    / {rec.original_medicine.pack_unit || t("common.unit")}
                                  </p>
                                </TableCell>

                                <TableCell className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Link
                                      to={`/medicines/${rec.alternative_medicine.medicine_id}`}
                                      className="font-semibold text-slate-900 hover:text-emerald-800 hover:underline"
                                    >
                                      {rec.alternative_medicine.brand_name}
                                    </Link>
                                    <CategoryBadge category={rec.alternative_medicine.category} />
                                  </div>
                                  <p className="text-xs text-slate-500">
                                    {rec.alternative_medicine.pack_label || t("savingsPage.packDetails")} &middot;{" "}
                                    {formatLocalizedCurrency(
                                      rec.alternative_medicine.unit_price,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable"),
                                      4
                                    )}{" "}
                                    / {rec.alternative_medicine.pack_unit || t("common.unit")}
                                  </p>
                                </TableCell>

                                <TableCell className="whitespace-nowrap text-xs tabular-nums">
                                  <div className="text-slate-700">
                                    {t("savingsPage.origPrefix")}{" "}
                                    <strong className="text-slate-900">
                                      {formatLocalizedCurrency(
                                        rec.original_pack_cost,
                                        rec.currency,
                                        intlLocale,
                                        t("common.unavailable")
                                      )}
                                    </strong>
                                  </div>
                                  <div className="text-emerald-900">
                                    {t("savingsPage.altRefPackPrefix")}{" "}
                                    <strong>
                                      {formatLocalizedCurrency(
                                        rec.alternative_comparable_cost,
                                        rec.currency,
                                        intlLocale,
                                        t("common.unavailable")
                                      )}
                                    </strong>
                                  </div>
                                </TableCell>

                                <TableCell className="whitespace-nowrap tabular-nums">
                                  <div className="font-bold text-emerald-800">
                                    {formatLocalizedCurrency(
                                      rec.estimated_savings,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable")
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-600">
                                    {formatPercentage(rec.savings_percentage)} (
                                    {formatLocalizedCurrency(
                                      rec.savings_per_unit,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable"),
                                      4
                                    )}
                                    {t("savingsPage.perUnitSuffix")})
                                  </div>
                                </TableCell>

                                <TableCell className="space-y-1.5 text-xs">
                                  <div>
                                    <span className="font-medium text-slate-700">{t("savingsPage.origPrefix")}</span>{" "}
                                    <span className="text-slate-600">
                                      {rec.original_medicine.source || t("common.catalog")}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="font-medium text-slate-700">{t("savingsPage.altPrefix")}</span>
                                    <span className="text-slate-600">
                                      {rec.alternative_medicine.source || t("common.catalog")}
                                    </span>
                                    {rec.alternative_medicine.verified ? (
                                      <Badge variant="emerald">{t("common.verified")}</Badge>
                                    ) : (
                                      <Badge variant="amber">
                                        {getLocalizedVerificationLabel(
                                          rec.alternative_medicine.verification_status,
                                          t,
                                          t("common.unverified")
                                        )}
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      {/* Mobile Stacked History Cards */}
                      <div className="grid gap-4 md:hidden">
                        {data.recent_comparisons.map((rec) => (
                          <Card key={rec.id}>
                            <CardHeader className="pb-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-medium text-slate-500">
                                  {formatLocalizedDate(rec.compared_at, intlLocale, t("common.dateUnavailable"))}
                                </span>
                                {rec.alternative_medicine.verified ? (
                                  <Badge variant="emerald">{t("common.verifiedAltPrice")}</Badge>
                                ) : (
                                  <Badge variant="amber">
                                    {getLocalizedVerificationLabel(
                                      rec.alternative_medicine.verification_status,
                                      t,
                                      t("common.unverified")
                                    )}
                                  </Badge>
                                )}
                              </div>
                              <CardTitle className="pt-1 text-base">
                                {rec.original_medicine.brand_name} &rarr; {rec.alternative_medicine.brand_name}
                              </CardTitle>
                              <CardDescription className="text-xs">
                                {t("savingsPage.sourcesLabel", {
                                  orig: rec.original_medicine.source || t("common.catalog"),
                                  alt: rec.alternative_medicine.source || t("common.catalog"),
                                })}
                              </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-3 text-xs">
                              <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 tabular-nums">
                                <div>
                                  <dt className="text-slate-500">{t("common.original")}</dt>
                                  <dd className="mt-0.5 font-semibold text-slate-900">
                                    {formatLocalizedCurrency(
                                      rec.original_pack_cost,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable")
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">{t("common.alternative")}</dt>
                                  <dd className="mt-0.5 font-semibold text-slate-900">
                                    {formatLocalizedCurrency(
                                      rec.alternative_comparable_cost,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable")
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">{t("savingsPage.savedDt")}</dt>
                                  <dd className="mt-0.5 font-bold text-emerald-800">
                                    {formatLocalizedCurrency(
                                      rec.estimated_savings,
                                      rec.currency,
                                      intlLocale,
                                      t("common.unavailable")
                                    )}{" "}
                                    ({formatPercentage(rec.savings_percentage)})
                                  </dd>
                                </div>
                              </dl>
                              <Link
                                to={`/medicines/${rec.original_medicine.medicine_id}/compare`}
                                className="inline-flex font-semibold text-emerald-800 underline"
                              >
                                {t("savingsPage.viewFullComparison")}
                              </Link>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </section>
                  </>
                )}
              </>
            )}

            {/* Honest Storage & Provenance Notice */}
            <Alert variant="info">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                <div>
                  <AlertTitle>{t("savingsPage.provenanceTitle")}</AlertTitle>
                  <AlertDescription>{data.storage_note}</AlertDescription>
                </div>
              </div>
            </Alert>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
