import {
  BadgeIndianRupee,
  FileUp,
  Info,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { CostSummaryCard, MonthlySavingsChart } from "@/components/savings/SavingsCharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { ApiError, fetchSavingsDashboard, type SavingsDashboardFilters } from "@/lib/api";
import { formatPercentage } from "@/lib/format";
import type { SavingsDashboardResponse } from "@/types/medicine";

export function SavingsDashboardPage() {
  const { intlLocale, t } = useLanguage();
  const { token, isAuthenticated, authLoading, logout } = useAuth();
  const dateFromId = useId();
  const dateToId = useId();
  const medicineInputId = useId();
  const medicineListId = useId();
  const verifiedOnlyId = useId();
  const dateErrorId = useId();
  const filterHeadingId = useId();
  const historyHeadingId = useId();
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

  const loadDashboard = (filters: SavingsDashboardFilters, activeToken: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    fetchSavingsDashboard(filters, activeToken, signal)
      .then((res) => setData(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setError(err);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    document.title = t("savingsPage.pageTitle");
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated || !token) {
      setData(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    loadDashboard(appliedFilters, token, controller.signal);
    return () => controller.abort();
  }, [appliedFilters, authLoading, isAuthenticated, token]);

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
      <div className="space-y-6 sm:space-y-8">
        {/* Page Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h1
              id="main-heading"
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
            >
              {t("savingsPage.heading")}
            </h1>
            <p className="text-sm leading-relaxed text-[#485D55] sm:text-base">{t("savingsPage.subheading")}</p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            <Link
              to="/search"
              className="inline-flex min-h-[48px] touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#145C46] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("savingsPage.compareMedicineCta")}</span>
            </Link>
            <Link
              to="/prescription"
              className="inline-flex min-h-[48px] touch-manipulation items-center justify-center gap-2 rounded-lg border border-[#6E857D] bg-white px-4 py-2.5 text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
            >
              <FileUp className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("savingsPage.uploadPrescriptionCta")}</span>
            </Link>
          </div>
        </header>

        {authLoading && <LoadingCardGrid count={3} />}

        {/* Guest Sign-In Guidance */}
        {!authLoading && !isAuthenticated && (
          <section className="space-y-4 rounded-lg border border-[#B8CEC2] bg-white p-5 sm:p-8">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[#D5E0DA] bg-[#EAF2ED] text-[#145C46]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="max-w-2xl space-y-2">
              <h2 className="text-xl font-bold text-[#172F27]">{t("savingsPage.authRequiredTitle")}</h2>
              <p className="text-sm leading-relaxed text-[#485D55]">{t("savingsPage.authRequiredDesc")}</p>
            </div>
            <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
              <Link
                to="/login"
                state={{ from: "/savings" }}
                className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg bg-[#145C46] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
              >
                {t("savingsPage.signInCta")}
              </Link>
              <Link
                to="/search"
                className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg border border-[#6E857D] bg-white px-4 py-2.5 text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
              >
                {t("savingsPage.compareMedicineCta")}
              </Link>
            </div>
          </section>
        )}

        {!authLoading && isAuthenticated && (
          <>
            {/* Explicit Distinction: Estimated Savings vs Actual Purchase Receipts */}
            <div className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3 text-xs text-[#8A4B12] sm:text-sm">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
                <div>
                  <span className="font-semibold">{t("savingsPage.estimateNoticeTitle")} </span>
                  <span>{t("savingsPage.estimateNoticeBody")}</span>
                </div>
              </div>
            </div>

            {/* Filter Controls */}
            <section
              aria-labelledby={filterHeadingId}
              className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
            >
              <div>
                <h2 id={filterHeadingId} className="text-base font-semibold text-[#172F27]">
                  {t("savingsPage.filterTitle")}
                </h2>
                <p className="mt-0.5 text-xs text-[#485D55] sm:text-sm">{t("savingsPage.filterDesc")}</p>
              </div>

              <search>
                <form
                  onSubmit={handleApplyFilters}
                  aria-label={t("savingsPage.filterFormAria")}
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
                >
                  <div className="space-y-1.5">
                    <label htmlFor={dateFromId} className="block text-xs font-medium text-[#485D55]">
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
                    <label htmlFor={dateToId} className="block text-xs font-medium text-[#485D55]">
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
                    <label htmlFor={medicineInputId} className="block text-xs font-medium text-[#485D55]">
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
                    <Button type="submit" className="flex-1">
                      {t("savingsPage.applyFilters")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleResetFilters}
                      disabled={
                        !hasActiveFilters &&
                        !draftDateFrom &&
                        !draftDateTo &&
                        !draftMedicine &&
                        !draftVerifiedOnly
                      }
                      aria-label={t("savingsPage.resetAria")}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>

                  <div className="flex items-start gap-2.5 sm:col-span-2 lg:col-span-5">
                    <input
                      id={verifiedOnlyId}
                      name="verified_alternative_only"
                      type="checkbox"
                      checked={draftVerifiedOnly}
                      onChange={(e) => setDraftVerifiedOnly(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#6E857D] accent-[#145C46]"
                    />
                    <label htmlFor={verifiedOnlyId} className="text-xs font-medium text-[#172F27]">
                      {t("savingsPage.verifiedOnlyLabel")}
                    </label>
                  </div>
                </form>
              </search>

              {dateValidationError && (
                <p id={dateErrorId} role="alert" className="text-xs font-semibold text-red-700">
                  {dateValidationError}
                </p>
              )}
            </section>

            {/* Loading State */}
            {loading && <LoadingCardGrid count={4} />}

            {/* Error State */}
            {!loading && Boolean(error) && (
              <ErrorStateCard
                title={t("savingsPage.errorTitle")}
                error={error ? getLocalizedApiErrorMessage(error, t) : error}
                onRetry={() => {
                  if (token) loadDashboard(appliedFilters, token);
                }}
              />
            )}

            {/* Loaded State */}
            {!loading && !error && data && (
              <div className="space-y-6 sm:space-y-8">
                {!data.has_any_history ? (
                  <section className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-[#C6D8CE] bg-white px-6 py-12 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#D5E0DA] bg-[#EAF2ED] text-[#145C46]">
                      <BadgeIndianRupee className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <div className="max-w-lg space-y-2">
                      <h2 className="text-lg font-semibold text-[#172F27]">{t("savingsPage.noHistoryTitle")}</h2>
                      <p className="text-sm leading-relaxed text-[#485D55]">
                        {t("savingsPage.noHistoryDescBefore")}{" "}
                        <strong className="font-semibold text-[#172F27]">
                          {t("savingsPage.noHistoryDescBold")}
                        </strong>{" "}
                        {t("savingsPage.noHistoryDescAfter")}
                      </p>
                    </div>
                    <div className="flex w-full max-w-md flex-col justify-center gap-2.5 pt-1 sm:w-auto sm:max-w-none sm:flex-row">
                      <Link
                        to="/search"
                        className="inline-flex min-h-[48px] touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#145C46] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
                      >
                        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t("savingsPage.searchToCompareCta")}</span>
                      </Link>
                      <Link
                        to="/prescription"
                        className="inline-flex min-h-[48px] touch-manipulation items-center justify-center gap-2 rounded-lg border border-[#6E857D] bg-white px-5 py-2.5 text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                      >
                        <FileUp className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                        <span>{t("savingsPage.uploadPrescriptionCta")}</span>
                      </Link>
                    </div>
                  </section>
                ) : (
                  <>
                    {/* Distinctive Personal Savings Overview Panel */}
                    <section
                      aria-labelledby="kpi-summary-heading"
                      className="rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
                    >
                      <h2 id="kpi-summary-heading" className="sr-only">
                        {t("savingsPage.kpiAria")}
                      </h2>

                      <div className="grid gap-5 lg:grid-cols-12 lg:items-stretch">
                        {/* Prominent Total Estimated Savings Feature Block */}
                        <div className="flex flex-col justify-between space-y-3 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] p-5 lg:col-span-5">
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-[#145C46]">
                              {t("savingsPage.totalSavingsLabel")}
                            </p>
                            <p className="text-3xl font-bold tracking-tight tabular-nums text-[#172F27] sm:text-4xl">
                              {formatLocalizedCurrency(
                                data.total_estimated_savings,
                                currency,
                                intlLocale,
                                t("common.unavailable")
                              )}
                            </p>
                          </div>
                          <div className="space-y-1.5 border-t border-[#C6D8CE] pt-3 text-xs text-[#485D55]">
                            <p>
                              {data.total_comparisons === 1
                                ? t("savingsPage.totalSavingsDescSingle", {
                                    count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                                  })
                                : t("savingsPage.totalSavingsDescPlural", {
                                    count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                                  })}
                            </p>
                            <p className="font-medium text-[#145C46]">{t("savingsPage.estimateTagNote")}</p>
                          </div>
                        </div>

                        {/* Supporting Cost & Comparison Metrics Grid */}
                        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
                          <div className="rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4">
                            <dt className="text-xs font-medium text-[#485D55]">{t("charts.originalCost")}</dt>
                            <dd className="mt-1 text-2xl font-bold tabular-nums text-[#172F27]">
                              {formatLocalizedCurrency(
                                data.cost_summary.original_total_cost,
                                currency,
                                intlLocale,
                                t("common.unavailable")
                              )}
                            </dd>
                            <p className="mt-1 text-xs text-[#485D55]">{t("charts.originalPrescribed")}</p>
                          </div>

                          <div className="rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4">
                            <dt className="text-xs font-medium text-[#485D55]">{t("charts.alternativeCost")}</dt>
                            <dd className="mt-1 text-2xl font-bold tabular-nums text-[#145C46]">
                              {formatLocalizedCurrency(
                                data.cost_summary.alternative_total_cost,
                                currency,
                                intlLocale,
                                t("common.unavailable")
                              )}
                            </dd>
                            <p className="mt-1 text-xs text-[#485D55]">{t("charts.matchedExact")}</p>
                          </div>

                          <div className="rounded-lg border border-[#D5E0DA] bg-white p-4">
                            <dt className="text-xs font-medium text-[#485D55]">
                              {t("savingsPage.totalComparedLabel")}
                            </dt>
                            <dd className="mt-1 text-2xl font-bold tabular-nums text-[#172F27]">
                              {formatLocalizedNumber(data.total_medicines_compared, intlLocale)}
                            </dd>
                            <p className="mt-1 text-xs text-[#485D55]">
                              {data.total_comparisons === 1
                                ? t("savingsPage.totalComparedDescSingle", {
                                    count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                                  })
                                : t("savingsPage.totalComparedDescPlural", {
                                    count: formatLocalizedNumber(data.total_comparisons, intlLocale),
                                  })}
                            </p>
                          </div>

                          <div className="rounded-lg border border-[#D5E0DA] bg-white p-4">
                            <dt className="text-xs font-medium text-[#485D55]">
                              {t("savingsPage.verifiedCoverageLabel")}
                            </dt>
                            <dd className="mt-1 text-2xl font-bold tabular-nums text-[#172F27]">
                              {formatLocalizedNumber(data.verified_alternative_comparisons, intlLocale)} /{" "}
                              {formatLocalizedNumber(data.total_comparisons, intlLocale)}
                            </dd>
                            <p className="mt-1 text-xs text-[#485D55]">
                              {data.cost_summary.average_savings_percentage !== null
                                ? t("savingsPage.avgReduction", {
                                    pct: formatPercentage(data.cost_summary.average_savings_percentage),
                                  })
                                : t("savingsPage.noCostInRange")}
                            </p>
                          </div>
                        </dl>
                      </div>
                    </section>

                    {data.total_comparisons === 0 ? (
                      <section className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#C6D8CE] bg-white px-6 py-10 text-center">
                        <h2 className="text-base font-semibold text-[#172F27]">
                          {t("savingsPage.filteredEmptyTitle")}
                        </h2>
                        <p className="max-w-md text-sm text-[#485D55]">{t("savingsPage.filteredEmptyDesc")}</p>
                        <Button type="button" variant="secondary" onClick={handleResetFilters}>
                          {t("common.resetFiltersTitle")}
                        </Button>
                      </section>
                    ) : (
                      <>
                        {/* Cost Summary + Monthly Chart */}
                        <section aria-label={t("savingsPage.chartsAria")} className="grid gap-6 lg:grid-cols-2">
                          <CostSummaryCard
                            summary={data.cost_summary}
                            totalComparisons={data.total_comparisons}
                          />
                          <MonthlySavingsChart buckets={data.monthly_savings} currency={currency} />
                        </section>

                        {/* Recent Comparison History */}
                        <section aria-labelledby={historyHeadingId} className="space-y-4">
                          <div>
                            <h2 id={historyHeadingId} className="text-xl font-bold text-[#172F27]">
                              {t("savingsPage.recentHistoryTitle")}
                            </h2>
                            <p className="mt-1 text-sm text-[#485D55]">{t("savingsPage.recentHistoryDesc")}</p>
                          </div>

                          {/* Desktop Table */}
                          <div
                            tabIndex={0}
                            role="region"
                            aria-labelledby={historyCaptionId}
                            className="hidden overflow-x-auto rounded-lg border border-[#D5E0DA] bg-white lg:block"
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
                                {data.recent_comparisons.map((rec) => {
                                  const estNum = Number(rec.estimated_savings);
                                  const isPositive = Number.isFinite(estNum) && estNum > 0;
                                  return (
                                    <TableRow key={rec.id}>
                                      <TableCell className="whitespace-nowrap text-xs text-[#485D55]">
                                        <div>
                                          {formatLocalizedDate(
                                            rec.compared_at,
                                            intlLocale,
                                            t("common.dateUnavailable")
                                          )}
                                        </div>
                                        <Link
                                          to={`/medicines/${rec.original_medicine.medicine_id}/compare`}
                                          className="mt-1 inline-block font-semibold text-[#145C46] underline hover:text-[#0F4635]"
                                        >
                                          {t("savingsPage.reopenCompare")}
                                        </Link>
                                      </TableCell>

                                      <TableCell className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <Link
                                            to={`/medicines/${rec.original_medicine.medicine_id}`}
                                            className="font-semibold text-[#172F27] hover:text-[#145C46] hover:underline"
                                          >
                                            {rec.original_medicine.brand_name}
                                          </Link>
                                          <CategoryBadge category={rec.original_medicine.category} />
                                        </div>
                                        <p className="text-xs text-[#485D55]">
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
                                            className="font-semibold text-[#172F27] hover:text-[#145C46] hover:underline"
                                          >
                                            {rec.alternative_medicine.brand_name}
                                          </Link>
                                          <CategoryBadge category={rec.alternative_medicine.category} />
                                        </div>
                                        <p className="text-xs text-[#485D55]">
                                          {rec.alternative_medicine.pack_label || t("savingsPage.packDetails")}{" "}
                                          &middot;{" "}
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
                                        <div className="text-[#485D55]">
                                          {t("savingsPage.origPrefix")}{" "}
                                          <strong className="text-[#172F27]">
                                            {formatLocalizedCurrency(
                                              rec.original_pack_cost,
                                              rec.currency,
                                              intlLocale,
                                              t("common.unavailable")
                                            )}
                                          </strong>
                                        </div>
                                        <div className="text-[#145C46]">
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
                                        <div
                                          className={`font-bold ${
                                            isPositive ? "text-[#145C46]" : "text-[#8A4B12]"
                                          }`}
                                        >
                                          {formatLocalizedCurrency(
                                            rec.estimated_savings,
                                            rec.currency,
                                            intlLocale,
                                            t("common.unavailable")
                                          )}
                                        </div>
                                        <div className="text-xs text-[#485D55]">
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
                                          <span className="font-medium text-[#172F27]">
                                            {t("savingsPage.origPrefix")}
                                          </span>{" "}
                                          <span className="text-[#485D55]">
                                            {rec.original_medicine.source || t("common.catalog")}
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1">
                                          <span className="font-medium text-[#172F27]">
                                            {t("savingsPage.altPrefix")}
                                          </span>
                                          <span className="text-[#485D55]">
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
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </div>

                          {/* Mobile & Tablet Stacked Rows */}
                          <ul className="grid list-none gap-3 p-0 lg:hidden">
                            {data.recent_comparisons.map((rec) => {
                              const estNum = Number(rec.estimated_savings);
                              const isPositive = Number.isFinite(estNum) && estNum > 0;
                              return (
                                <li
                                  key={rec.id}
                                  className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-4"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-[#485D55]">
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

                                  <div className="space-y-1">
                                    <h3 className="break-words text-base font-semibold text-[#172F27]">
                                      {rec.original_medicine.brand_name} &rarr; {rec.alternative_medicine.brand_name}
                                    </h3>
                                    <p className="text-xs text-[#485D55]">
                                      {t("savingsPage.sourcesLabel", {
                                        orig: rec.original_medicine.source || t("common.catalog"),
                                        alt: rec.alternative_medicine.source || t("common.catalog"),
                                      })}
                                    </p>
                                  </div>

                                  <dl className="grid grid-cols-2 gap-3 rounded-lg border border-[#D5E0DA]/70 bg-[#F6F8F5] p-3 text-xs tabular-nums sm:grid-cols-3">
                                    <div>
                                      <dt className="text-[#485D55]">{t("common.original")}</dt>
                                      <dd className="mt-0.5 font-semibold text-[#172F27]">
                                        {formatLocalizedCurrency(
                                          rec.original_pack_cost,
                                          rec.currency,
                                          intlLocale,
                                          t("common.unavailable")
                                        )}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="text-[#485D55]">{t("common.alternative")}</dt>
                                      <dd className="mt-0.5 font-semibold text-[#172F27]">
                                        {formatLocalizedCurrency(
                                          rec.alternative_comparable_cost,
                                          rec.currency,
                                          intlLocale,
                                          t("common.unavailable")
                                        )}
                                      </dd>
                                    </div>
                                    <div className="col-span-2 sm:col-span-1">
                                      <dt className="text-[#485D55]">{t("savingsPage.savedDt")}</dt>
                                      <dd
                                        className={`mt-0.5 font-bold ${
                                          isPositive ? "text-[#145C46]" : "text-[#8A4B12]"
                                        }`}
                                      >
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
                                    className="inline-flex min-h-[44px] touch-manipulation items-center text-xs font-semibold text-[#145C46] underline"
                                  >
                                    {t("savingsPage.viewFullComparison")}
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      </>
                    )}
                  </>
                )}

                {/* Honest Storage & Provenance Notice */}
                <div className="rounded-lg border border-[#D5E0DA] bg-white px-4 py-3 text-xs text-[#485D55] sm:text-sm">
                  <div className="flex items-start gap-2.5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#485D55]" aria-hidden="true" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#172F27]">{t("savingsPage.provenanceTitle")}</p>
                      <p className="leading-relaxed">{data.storage_note}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PageLayout>
  );
}
