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
import { fetchSavingsDashboard, type SavingsDashboardFilters } from "@/lib/api";
import { formatCurrency, formatDate, formatPercentage } from "@/lib/format";
import type { SavingsDashboardResponse } from "@/types/medicine";

export function SavingsDashboardPage() {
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
    document.title = "Savings Dashboard | DavaDisha";
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(appliedFilters, controller.signal);
    return () => controller.abort();
  }, [appliedFilters]);

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftDateFrom && draftDateTo && draftDateFrom > draftDateTo) {
      setDateValidationError("Start date cannot be after end date.");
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
              <span>Real Comparison History Only</span>
            </div>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Savings Dashboard
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              Track verified cost savings from medicine comparisons you have explicitly saved using real PostgreSQL
              prices and pack-size normalization.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/search"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Compare a Medicine</span>
            </Link>
            <Link
              to="/prescription"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>Upload Prescription</span>
            </Link>
          </div>
        </div>

        {/* Filter Controls */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Filter className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Filter Comparison History</span>
            </CardTitle>
            <CardDescription>
              Filter saved comparisons by date range, medicine name, or verified alternative prices.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <search>
              <form
                onSubmit={handleApplyFilters}
                aria-label="Savings comparison filters"
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              >
                <div className="space-y-1.5">
                  <label htmlFor={dateFromId} className="block text-xs font-medium text-slate-700">
                    From date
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
                    To date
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
                    Medicine name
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
                    placeholder="Filter by original or alternative brand..."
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
                    Apply Filters
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleResetFilters}
                    disabled={!hasActiveFilters && !draftDateFrom && !draftDateTo && !draftMedicine && !draftVerifiedOnly}
                    aria-label="Reset comparison filters"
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
                    Only show comparisons with verified alternative prices (e.g., PMBI Jan Aushadhi Rate Card)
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
            title="Unable to load savings dashboard"
            error={error}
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
                    <h2 className="text-lg font-semibold text-slate-900">No saved medicine comparisons yet</h2>
                    <p className="text-sm leading-relaxed text-slate-600">
                      DavaDisha records comparison history only when you explicitly compare a medicine and click{" "}
                      <strong>Save Comparison</strong> on an exact-composition alternative. Historical charts and
                      totals are never fabricated.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3 pt-1">
                    <Link
                      to="/search"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800"
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>Search Medicines to Compare</span>
                    </Link>
                    <Link
                      to="/prescription"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <FileUp className="h-4 w-4" aria-hidden="true" />
                      <span>Upload Prescription</span>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* KPI Summary Row */}
                <section aria-labelledby="kpi-summary-heading" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <h2 id="kpi-summary-heading" className="sr-only">
                    Savings summary metrics
                  </h2>

                  <Card className="border-emerald-200 bg-emerald-50/40">
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-900">
                        <BadgeIndianRupee className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>Total Estimated Savings</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-emerald-900">
                        {formatCurrency(data.total_estimated_savings, currency)}
                      </p>
                      <p className="text-xs text-slate-700">
                        Across {data.total_comparisons} saved pack-normalized comparison
                        {data.total_comparisons === 1 ? "" : "s"}
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <Pill className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>Total Medicines Compared</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-slate-900">
                        {data.total_medicines_compared}
                      </p>
                      <p className="text-xs text-slate-600">
                        Distinct reference medicines ({data.total_comparisons} total comparison
                        {data.total_comparisons === 1 ? "" : "s"})
                      </p>
                    </CardContent>
                  </Card>

                  <Card className="sm:col-span-2 lg:col-span-1">
                    <CardHeader className="pb-2">
                      <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>Verified Price Coverage</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1">
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-slate-900">
                        {data.verified_alternative_comparisons} / {data.total_comparisons}
                      </p>
                      <p className="text-xs text-slate-600">
                        {data.cost_summary.average_savings_percentage !== null
                          ? `Average reduction: ${formatPercentage(data.cost_summary.average_savings_percentage)}`
                          : "No cost comparison records in range"}
                      </p>
                    </CardContent>
                  </Card>
                </section>

                {/* Filtered Empty Check */}
                {data.total_comparisons === 0 ? (
                  <Card className="border-dashed">
                    <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                      <h2 className="text-base font-semibold text-slate-900">No comparisons match these filters</h2>
                      <p className="max-w-md text-sm text-slate-600">
                        Try widening the date range or clearing the medicine filter to see your saved comparison history.
                      </p>
                      <Button type="button" variant="secondary" onClick={handleResetFilters}>
                        Reset Filters
                      </Button>
                    </CardContent>
                  </Card>
                ) : (
                  <>
                    {/* Cost Summary + Monthly Chart */}
                    <section aria-label="Cost and monthly savings visualizations" className="grid gap-6 lg:grid-cols-2">
                      <CostSummaryCard summary={data.cost_summary} totalComparisons={data.total_comparisons} />
                      <MonthlySavingsChart buckets={data.monthly_savings} currency={currency} />
                    </section>

                    {/* Recent Comparison History */}
                    <section aria-labelledby="recent-history-heading" className="space-y-4">
                      <div>
                        <h2 id="recent-history-heading" className="text-xl font-bold text-slate-900">
                          Recent Comparison History
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">
                          Verified prices, normalized pack costs, and catalog sources from your recorded comparisons.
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
                            Recent medicine price comparisons and calculated savings
                          </caption>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Original Medicine</TableHead>
                              <TableHead>Selected Alternative</TableHead>
                              <TableHead>Original vs Alt Cost</TableHead>
                              <TableHead>Estimated Savings</TableHead>
                              <TableHead>Sources</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.recent_comparisons.map((rec) => (
                              <TableRow key={rec.id}>
                                <TableCell className="whitespace-nowrap text-xs text-slate-600">
                                  <div>{formatDate(rec.compared_at)}</div>
                                  <Link
                                    to={`/medicines/${rec.original_medicine.medicine_id}/compare`}
                                    className="mt-1 inline-block text-emerald-800 underline hover:text-emerald-950"
                                  >
                                    Re-open compare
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
                                    {rec.original_medicine.pack_label || "Pack details"} &middot;{" "}
                                    {formatCurrency(rec.original_medicine.unit_price, rec.currency, 4)} /{" "}
                                    {rec.original_medicine.pack_unit || "unit"}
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
                                    {rec.alternative_medicine.pack_label || "Pack details"} &middot;{" "}
                                    {formatCurrency(rec.alternative_medicine.unit_price, rec.currency, 4)} /{" "}
                                    {rec.alternative_medicine.pack_unit || "unit"}
                                  </p>
                                </TableCell>

                                <TableCell className="whitespace-nowrap text-xs tabular-nums">
                                  <div className="text-slate-700">
                                    Orig:{" "}
                                    <strong className="text-slate-900">
                                      {formatCurrency(rec.original_pack_cost, rec.currency)}
                                    </strong>
                                  </div>
                                  <div className="text-emerald-900">
                                    Alt (ref pack):{" "}
                                    <strong>{formatCurrency(rec.alternative_comparable_cost, rec.currency)}</strong>
                                  </div>
                                </TableCell>

                                <TableCell className="whitespace-nowrap tabular-nums">
                                  <div className="font-bold text-emerald-800">
                                    {formatCurrency(rec.estimated_savings, rec.currency)}
                                  </div>
                                  <div className="text-xs text-slate-600">
                                    {formatPercentage(rec.savings_percentage)} ({formatCurrency(rec.savings_per_unit, rec.currency, 4)}/unit)
                                  </div>
                                </TableCell>

                                <TableCell className="space-y-1.5 text-xs">
                                  <div>
                                    <span className="font-medium text-slate-700">Orig:</span>{" "}
                                    <span className="text-slate-600">{rec.original_medicine.source || "Catalog"}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="font-medium text-slate-700">Alt:</span>
                                    <span className="text-slate-600">
                                      {rec.alternative_medicine.source || "Catalog"}
                                    </span>
                                    {rec.alternative_medicine.verified ? (
                                      <Badge variant="emerald">Verified</Badge>
                                    ) : (
                                      <Badge variant="amber">
                                        {rec.alternative_medicine.verification_status || "unverified"}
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
                                <span className="text-xs font-medium text-slate-500">{formatDate(rec.compared_at)}</span>
                                {rec.alternative_medicine.verified ? (
                                  <Badge variant="emerald">Verified Alt Price</Badge>
                                ) : (
                                  <Badge variant="amber">
                                    {rec.alternative_medicine.verification_status || "unverified"}
                                  </Badge>
                                )}
                              </div>
                              <CardTitle className="pt-1 text-base">
                                {rec.original_medicine.brand_name} &rarr; {rec.alternative_medicine.brand_name}
                              </CardTitle>
                              <CardDescription className="text-xs">
                                Sources: {rec.original_medicine.source || "Catalog"} vs{" "}
                                {rec.alternative_medicine.source || "Catalog"}
                              </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-3 text-xs">
                              <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 tabular-nums">
                                <div>
                                  <dt className="text-slate-500">Original</dt>
                                  <dd className="mt-0.5 font-semibold text-slate-900">
                                    {formatCurrency(rec.original_pack_cost, rec.currency)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Alternative</dt>
                                  <dd className="mt-0.5 font-semibold text-slate-900">
                                    {formatCurrency(rec.alternative_comparable_cost, rec.currency)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Saved</dt>
                                  <dd className="mt-0.5 font-bold text-emerald-800">
                                    {formatCurrency(rec.estimated_savings, rec.currency)} (
                                    {formatPercentage(rec.savings_percentage)})
                                  </dd>
                                </div>
                              </dl>
                              <Link
                                to={`/medicines/${rec.original_medicine.medicine_id}/compare`}
                                className="inline-flex font-semibold text-emerald-800 underline"
                              >
                                View full medicine comparison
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
                  <AlertTitle>Comparison History &amp; Price Provenance</AlertTitle>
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
