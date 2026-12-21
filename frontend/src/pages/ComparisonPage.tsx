import { AlertTriangle, ArrowLeft, BookmarkCheck, BookmarkPlus, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge, MatchClassificationBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchMedicineComparison, recordMedicineComparison } from "@/lib/api";
import { formatCurrency, formatDate, formatPercentage } from "@/lib/format";
import type { EquivalenceMatchItem, MedicineComparisonResponse, SavedComparisonRecord } from "@/types/medicine";

export function ComparisonPage() {
  const { id } = useParams<{ id: string }>();
  const compareTableCaptionId = useId();

  const [data, setData] = useState<MedicineComparisonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [savingCandidateId, setSavingCandidateId] = useState<number | null>(null);
  const [savedRecords, setSavedRecords] = useState<Record<number, SavedComparisonRecord>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveAnnouncement, setSaveAnnouncement] = useState<string>("");

  const loadComparison = (signal?: AbortSignal) => {
    if (!id) {
      setError(new Error("Missing medicine ID."));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    setSavedRecords({});
    setSaveError(null);
    fetchMedicineComparison(id, false, signal, {
      limitPerGroup: 10,
      offset: 0,
      includeNonExact: true,
    })
      .then((res) => setData(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err);
      })
      .finally(() => setLoading(false));
  };

  const handleLoadMoreExact = async () => {
    if (!id || !data || loadingMore || !data.has_more_exact) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const nextPage = await fetchMedicineComparison(id, false, undefined, {
        limitPerGroup: 10,
        offset: data.exact_matches.length,
        includeNonExact: false,
      });
      setData((prev) => {
        if (!prev) return nextPage;
        const existingMatchIds = new Set(prev.exact_matches.map((m) => m.candidate_id));
        const newExact = nextPage.exact_matches.filter((m) => !existingMatchIds.has(m.candidate_id));
        const existingCompIds = new Set(prev.comparisons.map((c) => c.candidate_id));
        const newComparisons = nextPage.comparisons.filter((c) => !existingCompIds.has(c.candidate_id));
        const mergedComparisons = [...prev.comparisons, ...newComparisons];
        const mergedExact = [...prev.exact_matches, ...newExact];
        const comparableCount = mergedComparisons.filter((c) => c.comparable).length;
        const jaCount = mergedComparisons.filter((c) => c.category === "jan_aushadhi").length;

        return {
          ...prev,
          exact_matches: mergedExact,
          comparisons: mergedComparisons,
          comparable_count: comparableCount,
          unavailable_count: mergedComparisons.length - comparableCount,
          jan_aushadhi_count: jaCount,
          jan_aushadhi_available: prev.jan_aushadhi_available || jaCount > 0,
          has_more_exact: Boolean(nextPage.has_more_exact),
        };
      });
    } catch (err) {
      setLoadMoreError(err instanceof Error ? err.message : "Failed to load more equivalent medicines.");
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSaveComparison = async (candidateId: number) => {
    if (!data || savingCandidateId !== null) return;
    setSavingCandidateId(candidateId);
    setSaveError(null);
    try {
      const record = await recordMedicineComparison(data.reference_medicine_id, candidateId);
      setSavedRecords((prev) => ({ ...prev, [candidateId]: record }));
      setSaveAnnouncement(
        `Saved comparison between ${record.original_medicine.brand_name} and ${record.alternative_medicine.brand_name} to your Savings Dashboard.`
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save comparison record.");
    } finally {
      setSavingCandidateId(null);
    }
  };

  useEffect(() => {
    document.title = data
      ? `Compare: ${data.reference_brand_name} | DavaDisha`
      : "Equivalence & Price Comparison | DavaDisha";
  }, [data]);

  useEffect(() => {
    const controller = new AbortController();
    loadComparison(controller.signal);
    return () => controller.abort();
  }, [id]);

  const nonEquivalentItems: EquivalenceMatchItem[] = data
    ? [...data.different_formulation_or_strength, ...data.therapeutic_alternatives]
    : [];

  return (
    <PageLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={id ? `/medicines/${id}` : "/search"}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-emerald-800 hover:text-emerald-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to medicine details</span>
          </Link>
        </div>

        {loading && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="sr-only">
              Loading equivalence and price comparison
            </h1>
            <LoadingCardGrid count={4} />
          </>
        )}

        {!loading && Boolean(error) && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
              Equivalence &amp; Price Comparison
            </h1>
            <ErrorStateCard
              title="Unable to load comparison data"
              error={error}
              onRetry={() => loadComparison()}
            />
          </>
        )}

        {!loading && !error && data && (
          <div className="space-y-8">
            {/* Reference Medicine Summary */}
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                      Reference Medicine
                    </p>
                    <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900 sm:text-3xl">
                      {data.reference_brand_name}
                    </h1>
                    <p className="text-sm text-slate-600">
                      {data.reference_dosage_form || "Form unavailable"} &middot;{" "}
                      {data.reference_strength || "Strength unavailable"} &middot;{" "}
                      {data.reference_route || "Route unavailable"}
                    </p>
                  </div>
                  <CategoryBadge category={data.reference_category} />
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <dl className="grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Reference Pack Price</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-slate-900">
                      {data.reference_price.price_available
                        ? formatCurrency(data.reference_price.effective_price, data.reference_price.currency)
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Reference Unit Price</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-slate-900">
                      {data.reference_price.unit_price !== null
                        ? `${formatCurrency(data.reference_price.unit_price, data.reference_price.currency, 4)} / ${
                            data.reference_price.pack_unit || "unit"
                          }`
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Price Source</dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {data.reference_price.source || "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Last Updated</dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {formatDate(data.reference_price.last_updated)}
                    </dd>
                  </div>
                </dl>

                {/* Jan Aushadhi status */}
                {data.jan_aushadhi_available ? (
                  <Alert variant="success">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                      <div>
                        <AlertTitle>
                          {data.jan_aushadhi_count} Jan Aushadhi (PMBI) exact-composition match
                          {data.jan_aushadhi_count > 1 ? "es" : ""} found
                        </AlertTitle>
                        <AlertDescription>
                          Verified against imported PMBI Jan Aushadhi records with matching active ingredients,
                          strengths, dosage form, and route.
                        </AlertDescription>
                      </div>
                    </div>
                  </Alert>
                ) : (
                  <Alert variant="info">
                    <div className="flex items-start gap-2.5">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      <div>
                        <AlertTitle>No verified Jan Aushadhi record found for this exact composition</AlertTitle>
                        <AlertDescription>
                          DavaDisha never assumes a Jan Aushadhi equivalent exists without a verified database match.
                        </AlertDescription>
                      </div>
                    </div>
                  </Alert>
                )}

                {data.warnings.length > 0 && (
                  <Alert variant="warning">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
                      <div>
                        <AlertTitle>Composition &amp; Pricing Notices</AlertTitle>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                          {data.warnings.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Alert>
                )}
              </CardContent>
            </Card>

            {/* Section 1: Exact Composition Matches & Unit Price Comparison */}
            <section className="space-y-4" aria-labelledby="exact-matches-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="exact-matches-heading" className="text-xl font-bold text-slate-900">
                    Exact Composition Matches &amp; Unit Price Comparison
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Only exact-composition matches are unit-price compared. Results are ranked by clinical verification
                    and availability rather than price alone. Explicitly save a comparison to track it on your Savings
                    Dashboard.
                  </p>
                </div>
                <Link
                  to="/savings"
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  Open Savings Dashboard
                </Link>
              </div>

              <div aria-live="polite" className="sr-only">
                {saveAnnouncement}
              </div>

              {saveError && (
                <Alert variant="error" role="alert">
                  <AlertTitle>Unable to save comparison</AlertTitle>
                  <AlertDescription>{saveError}</AlertDescription>
                </Alert>
              )}

              {data.comparisons.length === 0 ? (
                <EmptyStateCard
                  title="No exact composition matches found"
                  description="No other records in the database matched every active ingredient, strength, dosage form, route, and release characteristic."
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={compareTableCaptionId}
                    className="responsive-table-region hidden overflow-x-auto rounded-xl border border-slate-200 md:block"
                  >
                    <Table>
                      <caption id={compareTableCaptionId} className="sr-only">
                        Exact composition matches and unit price comparisons for {data.reference_brand_name}
                      </caption>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Medicine &amp; Matching Reasons</TableHead>
                          <TableHead>Pack Size</TableHead>
                          <TableHead>Pack Price</TableHead>
                          <TableHead>Unit Price</TableHead>
                          <TableHead>Savings</TableHead>
                          <TableHead>Source &amp; Date</TableHead>
                          <TableHead>Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.comparisons.map((item) => (
                          <TableRow key={item.candidate_id}>
                            <TableCell className="max-w-sm space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  to={`/medicines/${item.candidate_id}`}
                                  className="font-semibold text-slate-900 hover:text-emerald-800 hover:underline"
                                >
                                  {item.brand_name}
                                </Link>
                                <CategoryBadge category={item.category} />
                              </div>
                              <p className="text-xs text-slate-600">
                                {item.manufacturer_name || "Manufacturer unavailable"}
                              </p>
                              {item.matching_reasons.length > 0 && (
                                <ul className="list-disc space-y-0.5 pl-4 text-xs text-emerald-900">
                                  {item.matching_reasons.map((reason, idx) => (
                                    <li key={idx}>{reason}</li>
                                  ))}
                                </ul>
                              )}
                              {item.pack_size_note && (
                                <p className="text-xs text-slate-500">{item.pack_size_note}</p>
                              )}
                            </TableCell>

                            <TableCell className="text-xs text-slate-700">
                              {item.pack_label || "Unavailable"}
                            </TableCell>

                            <TableCell className="font-medium tabular-nums">
                              {item.price_available ? item.price_display : "Unavailable"}
                            </TableCell>

                            <TableCell className="font-semibold tabular-nums text-slate-900">
                              {item.unit_price !== null
                                ? formatCurrency(item.unit_price, item.currency, 4)
                                : "Unavailable"}
                            </TableCell>

                            <TableCell className="tabular-nums">
                              {item.comparable && item.savings_per_unit !== null ? (
                                <div className="space-y-0.5">
                                  <p
                                    className={
                                      item.is_cheaper_than_reference
                                        ? "font-semibold text-emerald-800"
                                        : "font-medium text-slate-700"
                                    }
                                  >
                                    {formatPercentage(item.savings_percentage)}
                                  </p>
                                  <p className="text-xs text-slate-600">
                                    {formatCurrency(item.savings_per_unit, item.currency, 4)} / unit
                                  </p>
                                  {item.savings_for_reference_pack !== null && (
                                    <p className="text-[11px] text-slate-500">
                                      {formatCurrency(item.savings_for_reference_pack, item.currency)} per ref pack
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-slate-500">
                                  {item.unavailable_reason || "Unavailable"}
                                </span>
                              )}
                            </TableCell>

                            <TableCell className="space-y-1 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.verified ? (
                                  <Badge variant="emerald">Verified</Badge>
                                ) : (
                                  <Badge variant="amber">{item.verification_status || "unverified"}</Badge>
                                )}
                              </div>
                              <p className="text-slate-700">{item.source || "Source unavailable"}</p>
                              <p className="text-slate-500">{formatDate(item.last_updated)}</p>
                            </TableCell>

                            <TableCell>
                              {item.comparable ? (
                                savedRecords[item.candidate_id] ? (
                                  <div className="space-y-1">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                                      <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                                      Saved
                                    </span>
                                    <div>
                                      <Link
                                        to="/savings"
                                        className="text-xs font-medium text-emerald-800 underline hover:text-emerald-950"
                                      >
                                        View dashboard
                                      </Link>
                                    </div>
                                  </div>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={savingCandidateId === item.candidate_id}
                                    onClick={() => handleSaveComparison(item.candidate_id)}
                                    className="whitespace-nowrap"
                                  >
                                    <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                    {savingCandidateId === item.candidate_id ? "Saving..." : "Save Comparison"}
                                  </Button>
                                )
                              ) : (
                                <span className="text-xs text-slate-400">Not comparable</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Stacked Cards */}
                  <div className="grid gap-4 md:hidden">
                    {data.comparisons.map((item) => (
                      <Card key={item.candidate_id}>
                        <CardHeader className="pb-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <CategoryBadge category={item.category} />
                            {item.verified ? (
                              <Badge variant="emerald">Verified</Badge>
                            ) : (
                              <Badge variant="amber">{item.verification_status || "unverified"}</Badge>
                            )}
                          </div>
                          <CardTitle className="pt-1 text-base">
                            <Link to={`/medicines/${item.candidate_id}`} className="hover:underline">
                              {item.brand_name}
                            </Link>
                          </CardTitle>
                          <CardDescription>{item.manufacturer_name || "Manufacturer unavailable"}</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm">
                          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
                            <div>
                              <dt className="text-slate-500">Pack Price</dt>
                              <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
                                {item.price_available ? item.price_display : "Unavailable"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Unit Price</dt>
                              <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
                                {item.unit_price !== null
                                  ? formatCurrency(item.unit_price, item.currency, 4)
                                  : "Unavailable"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Savings</dt>
                              <dd className="mt-0.5 font-semibold tabular-nums text-emerald-800">
                                {item.comparable && item.savings_percentage !== null
                                  ? `${formatPercentage(item.savings_percentage)}`
                                  : "Unavailable"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Updated</dt>
                              <dd className="mt-0.5 font-medium text-slate-800">{formatDate(item.last_updated)}</dd>
                            </div>
                          </dl>
                          {item.pack_size_note && <p className="text-xs text-slate-500">{item.pack_size_note}</p>}
                          {item.comparable && (
                            <div className="pt-1">
                              {savedRecords[item.candidate_id] ? (
                                <Link
                                  to="/savings"
                                  className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-emerald-800 underline"
                                >
                                  <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                                  <span>Saved — View Savings Dashboard</span>
                                </Link>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={savingCandidateId === item.candidate_id}
                                  onClick={() => handleSaveComparison(item.candidate_id)}
                                  className="w-full"
                                >
                                  <BookmarkPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                  {savingCandidateId === item.candidate_id ? "Saving..." : "Save Comparison"}
                                </Button>
                              )}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>

                  {(data.has_more_exact || loadMoreError) && (
                    <div className="flex flex-col items-center gap-2 pt-2">
                      {loadMoreError && (
                        <p className="text-xs font-medium text-red-700" role="alert">
                          {loadMoreError}
                        </p>
                      )}
                      {data.has_more_exact && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={loadingMore}
                          onClick={handleLoadMoreExact}
                        >
                          {loadingMore
                            ? "Loading more equivalents..."
                            : `Load More Exact Equivalents (showing ${data.comparisons.length})`}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Section 2: Non-Equivalent Alternatives */}
            <section className="space-y-4" aria-labelledby="non-equivalent-heading">
              <div>
                <h2 id="non-equivalent-heading" className="text-xl font-bold text-slate-900">
                  Non-Equivalent Formulations &amp; Therapeutic Alternatives
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  These products differ in strength, dosage form, release profile, route, or active ingredients.
                  They are excluded from price-savings comparisons and require professional clinical review.
                </p>
              </div>

              {nonEquivalentItems.length === 0 ? (
                <Card className="border-dashed">
                  <CardContent className="p-6 text-sm text-slate-600">
                    No non-equivalent formulations or therapeutic alternatives were returned for this medicine.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {nonEquivalentItems.map((alt) => (
                    <Card key={alt.candidate_id}>
                      <CardHeader className="pb-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <MatchClassificationBadge classification={alt.classification} />
                          <CategoryBadge category={alt.category} />
                        </div>
                        <CardTitle className="pt-1 text-base">
                          <Link to={`/medicines/${alt.candidate_id}`} className="hover:underline">
                            {alt.brand_name}
                          </Link>
                        </CardTitle>
                        <CardDescription>
                          {alt.manufacturer_name || "Manufacturer unavailable"} &middot;{" "}
                          {alt.dosage_form || "Form unavailable"} &middot; {alt.strength || "Strength unavailable"}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3 text-xs">
                        {alt.professional_review_required && (
                          <div className="flex items-center gap-1.5 font-medium text-amber-900">
                            <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                            <span>Professional review required — not directly interchangeable</span>
                          </div>
                        )}
                        {alt.mismatches.length > 0 && (
                          <div>
                            <p className="font-semibold text-slate-700">Differences / Mismatches</p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                              {alt.mismatches.map((m, idx) => (
                                <li key={idx}>{m}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {alt.matching_reasons.length > 0 && (
                          <div>
                            <p className="font-semibold text-slate-700">Shared Characteristics</p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                              {alt.matching_reasons.map((r, idx) => (
                                <li key={idx}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
