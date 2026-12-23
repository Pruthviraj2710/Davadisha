import {
  AlertTriangle,
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ExternalLink,
  Info,
  MapPin,
  ShieldAlert,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge, MatchClassificationBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OFFICIAL_PMBJP_KENDRA_LOCATOR_URL } from "@/data/schemes";
import { useLanguage } from "@/i18n";
import type { TranslationKey } from "@/i18n/en";
import type { TranslationVars } from "@/i18n/LanguageContext";
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import { ApiError, fetchMedicineComparison, recordMedicineComparison } from "@/lib/api";
import { formatPercentage } from "@/lib/format";
import { buildPharmacyFinderPath } from "@/lib/pharmacyLinks";
import type {
  EquivalenceMatchItem,
  MedicineComparisonResponse,
  PriceComparisonEntry,
  SavedComparisonRecord,
} from "@/types/medicine";

type Translator = (key: TranslationKey, vars?: TranslationVars) => string;

function formatPackLabel(item: PriceComparisonEntry, unavailableLabel: string): string {
  if (item.pack_label?.trim()) return item.pack_label;
  if (item.pack_size !== null && item.pack_size !== undefined && String(item.pack_size).trim()) {
    return item.pack_unit ? `${item.pack_size} ${item.pack_unit}` : String(item.pack_size);
  }
  return unavailableLabel;
}

function getCandidateComposition(match: EquivalenceMatchItem | undefined, unavailableLabel: string): string {
  if (!match || !match.ingredient_comparisons || match.ingredient_comparisons.length === 0) {
    return unavailableLabel;
  }
  return match.ingredient_comparisons
    .map((ic) => (ic.candidate_strength ? `${ic.ingredient_name} (${ic.candidate_strength})` : ic.ingredient_name))
    .join(" + ");
}

function getVerificationBadgeVariant(status: string | null | undefined, verified: boolean) {
  if (verified) return "emerald" as const;
  if (status === "deprecated") return "slate" as const;
  return "amber" as const;
}

interface SavingsSummary {
  kind: "positive" | "equal" | "higher" | "unavailable";
  headline: string;
  detailUnit?: string;
  detailPack?: string;
}

function getSavingsSummary(item: PriceComparisonEntry, intlLocale: string, t: Translator): SavingsSummary {
  if (!item.comparable || item.savings_per_unit === null || item.savings_percentage === null) {
    return {
      kind: "unavailable",
      headline: item.unavailable_reason || t("common.unavailable"),
    };
  }

  const perUnit = Number(item.savings_per_unit);
  const pct = Number(item.savings_percentage);
  const refPackDiff =
    item.savings_for_reference_pack !== null ? Number(item.savings_for_reference_pack) : null;

  if (!Number.isFinite(perUnit) || !Number.isFinite(pct)) {
    return {
      kind: "unavailable",
      headline: t("common.unavailable"),
    };
  }

  if (perUnit > 0) {
    const unitFormatted = formatLocalizedCurrency(perUnit, item.currency, intlLocale, t("common.unavailable"), 4);
    const packFormatted =
      refPackDiff !== null
        ? formatLocalizedCurrency(refPackDiff, item.currency, intlLocale, t("common.unavailable"))
        : null;
    return {
      kind: "positive",
      headline: t("comparePage.savePct", { pct: formatPercentage(pct) }),
      detailUnit: t("comparePage.perUnit", { price: unitFormatted }),
      detailPack: packFormatted ? t("comparePage.perRefPack", { price: packFormatted }) : undefined,
    };
  }

  if (perUnit < 0) {
    const absUnitFormatted = formatLocalizedCurrency(
      Math.abs(perUnit),
      item.currency,
      intlLocale,
      t("common.unavailable"),
      4
    );
    const absPackFormatted =
      refPackDiff !== null
        ? formatLocalizedCurrency(Math.abs(refPackDiff), item.currency, intlLocale, t("common.unavailable"))
        : null;
    return {
      kind: "higher",
      headline: t("comparePage.higherPct", { pct: formatPercentage(Math.abs(pct)) }),
      detailUnit: t("comparePage.higherPerUnit", { price: absUnitFormatted }),
      detailPack: absPackFormatted ? t("comparePage.higherPerRefPack", { price: absPackFormatted }) : undefined,
    };
  }

  return {
    kind: "equal",
    headline: t("comparePage.sameUnitPrice"),
  };
}

function ProportionalPriceBar({
  unitPrice,
  maxUnitPrice,
  tone,
}: {
  unitPrice: string | number | null;
  maxUnitPrice: number | null;
  tone: "positive" | "equal" | "higher" | "reference";
}) {
  if (unitPrice === null || unitPrice === undefined || maxUnitPrice === null || maxUnitPrice <= 0) {
    return null;
  }
  const numeric = Number(unitPrice);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  const ratioPct = Math.max(4, Math.min(100, Math.round((numeric / maxUnitPrice) * 100)));
  const fillClass =
    tone === "positive"
      ? "bg-[#145C46]"
      : tone === "higher"
        ? "bg-[#8A4B12]"
        : "bg-[#6E857D]";

  return (
    <div aria-hidden="true" className="mt-1.5 h-1.5 w-full max-w-[140px] overflow-hidden rounded-full bg-[#EAF2ED]">
      <div className={`h-full rounded-full ${fillClass}`} style={{ width: `${ratioPct}%` }} />
    </div>
  );
}

export function ComparisonPage() {
  const { intlLocale, t } = useLanguage();
  const { token, isAuthenticated, logout } = useAuth();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const compareTableCaptionId = useId();
  const schemesSectionId = useId();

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
      setError(new Error(t("comparePage.missingIdError")));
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
      setLoadMoreError(getLocalizedApiErrorMessage(err, t, t("comparePage.loadMoreErrorFallback")));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSaveComparison = async (candidateId: number) => {
    if (!data || savingCandidateId !== null) return;
    if (!isAuthenticated || !token) {
      navigate("/login", { state: { from: id ? `/medicines/${id}/compare` : "/savings" } });
      return;
    }
    setSavingCandidateId(candidateId);
    setSaveError(null);
    try {
      const record = await recordMedicineComparison(data.reference_medicine_id, candidateId, token);
      setSavedRecords((prev) => ({ ...prev, [candidateId]: record }));
      setSaveAnnouncement(
        t("comparePage.saveAnnouncement", {
          orig: record.original_medicine.brand_name,
          alt: record.alternative_medicine.brand_name,
        })
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate("/login", { state: { from: id ? `/medicines/${id}/compare` : "/savings" } });
        return;
      }
      setSaveError(getLocalizedApiErrorMessage(err, t, t("comparePage.saveErrorFallback")));
    } finally {
      setSavingCandidateId(null);
    }
  };

  useEffect(() => {
    document.title = data
      ? t("comparePage.pageTitleMedicine", { brand: data.reference_brand_name })
      : t("comparePage.pageTitleDefault");
  }, [data, t]);

  useEffect(() => {
    const controller = new AbortController();
    loadComparison(controller.signal);
    return () => controller.abort();
  }, [id]);

  const exactMatchById = useMemo(() => {
    const map = new Map<number, EquivalenceMatchItem>();
    if (!data) return map;
    for (const item of data.exact_matches) {
      map.set(item.candidate_id, item);
    }
    return map;
  }, [data]);

  const maxComparableUnitPrice = useMemo(() => {
    if (!data) return null;
    const values: number[] = [];
    if (data.reference_price.unit_price !== null) {
      const refNum = Number(data.reference_price.unit_price);
      if (Number.isFinite(refNum) && refNum > 0) values.push(refNum);
    }
    for (const c of data.comparisons) {
      if (c.comparable && c.unit_price !== null) {
        const candNum = Number(c.unit_price);
        if (Number.isFinite(candNum) && candNum > 0) values.push(candNum);
      }
    }
    return values.length > 0 ? Math.max(...values) : null;
  }, [data]);

  const nonEquivalentItems: EquivalenceMatchItem[] = useMemo(
    () => (data ? [...data.different_formulation_or_strength, ...data.therapeutic_alternatives] : []),
    [data]
  );

  return (
    <PageLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={id ? `/medicines/${id}` : "/search"}
            className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 text-sm font-semibold text-[#145C46] hover:underline"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("comparePage.backToDetails")}</span>
          </Link>
          {data && (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={buildPharmacyFinderPath({
                  medicineName: data.reference_brand_name,
                  janAushadhi: data.jan_aushadhi_available,
                })}
                className="inline-flex min-h-[44px] touch-manipulation items-center gap-2 rounded-lg border border-[#6E857D] bg-white px-3.5 py-2 text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED] sm:text-sm"
              >
                <MapPin className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                <span>{t("comparePage.findPharmacyCta")}</span>
              </Link>
            </div>
          )}
        </div>

        {loading && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="sr-only">
              {t("comparePage.loadingHeading")}
            </h1>
            <LoadingCardGrid count={4} />
          </>
        )}

        {!loading && Boolean(error) && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-[#172F27]">
              {t("comparePage.heading")}
            </h1>
            <ErrorStateCard
              title={t("comparePage.errorTitle")}
              error={error ? getLocalizedApiErrorMessage(error, t) : error}
              onRetry={() => loadComparison()}
            />
          </>
        )}

        {!loading && !error && data && (
          <div className="space-y-6">
            {/* Compact Reference Medicine & Price Summary */}
            <section
              aria-labelledby="main-heading"
              className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#145C46]">
                    {t("comparePage.referenceMedicine")}
                  </p>
                  <h1
                    id="main-heading"
                    tabIndex={-1}
                    className="break-words text-xl font-bold text-[#172F27] sm:text-2xl"
                  >
                    {data.reference_brand_name}
                  </h1>
                  <p className="text-xs text-[#485D55] sm:text-sm">
                    {data.reference_dosage_form || t("common.formUnavailable")} &middot;{" "}
                    {data.reference_strength || t("common.strengthUnavailable")} &middot;{" "}
                    {data.reference_route || t("common.routeUnavailable")}
                  </p>
                </div>
                <CategoryBadge category={data.reference_category} />
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-[#D5E0DA]/80 pt-3 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-[#485D55]">{t("comparePage.refPackPrice")}</dt>
                  <dd className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                    {data.reference_price.price_available
                      ? formatLocalizedCurrency(
                          data.reference_price.effective_price,
                          data.reference_price.currency,
                          intlLocale,
                          t("common.unavailable")
                        )
                      : t("common.unavailable")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#485D55]">{t("comparePage.refUnitPrice")}</dt>
                  <dd className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                    {data.reference_price.unit_price !== null ? (
                      <>
                        <span>
                          {`${formatLocalizedCurrency(
                            data.reference_price.unit_price,
                            data.reference_price.currency,
                            intlLocale,
                            t("common.unavailable"),
                            4
                          )} / ${data.reference_price.pack_unit || t("common.unit")}`}
                        </span>
                        <ProportionalPriceBar
                          unitPrice={data.reference_price.unit_price}
                          maxUnitPrice={maxComparableUnitPrice}
                          tone="reference"
                        />
                      </>
                    ) : (
                      t("common.unavailable")
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#485D55]">{t("comparePage.priceSource")}</dt>
                  <dd className="mt-0.5 break-words font-medium text-[#172F27]">
                    {data.reference_price.source || t("common.unavailable")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#485D55]">{t("comparePage.lastUpdated")}</dt>
                  <dd className="mt-0.5 font-medium text-[#172F27]">
                    {formatLocalizedDate(
                      data.reference_price.last_updated,
                      intlLocale,
                      t("common.dateUnavailable")
                    )}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Small Contextual Jan Aushadhi Match Availability Notice */}
            {data.jan_aushadhi_available ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-4 py-3 text-sm text-[#172F27]"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                  <p className="text-xs leading-relaxed sm:text-sm">
                    <strong className="font-semibold">
                      {data.jan_aushadhi_count > 1
                        ? t("comparePage.jaFoundTitlePlural", { count: data.jan_aushadhi_count })
                        : t("comparePage.jaFoundTitleSingle", { count: data.jan_aushadhi_count })}
                      .
                    </strong>{" "}
                    <span className="text-[#485D55]">{t("comparePage.jaFoundDesc")}</span>
                  </p>
                </div>
                <a
                  href={OFFICIAL_PMBJP_KENDRA_LOCATOR_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-semibold text-[#145C46] hover:underline"
                >
                  <span>{t("comparePage.kendraQuickLink")}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("schemesPage.opensNewTabSr")}</span>
                </a>
              </div>
            ) : (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-[#D5E0DA] bg-white px-4 py-3 text-xs text-[#485D55] sm:text-sm"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#485D55]" aria-hidden="true" />
                <p>
                  <strong className="font-semibold text-[#172F27]">{t("comparePage.jaNotFoundTitle")}.</strong>{" "}
                  <span>{t("comparePage.jaNotFoundDesc")}</span>
                </p>
              </div>
            )}

            {/* Section 1: Exact Composition Matches & Unit Price Comparison */}
            <section className="space-y-4" aria-labelledby="exact-matches-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <h2 id="exact-matches-heading" className="text-xl font-bold text-[#172F27]">
                    {t("comparePage.exactMatchesTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#485D55]">{t("comparePage.exactMatchesDesc")}</p>
                </div>

                {/* Compact Save / Sign-In Controls Beside Comparison Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {!isAuthenticated && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D5E0DA] bg-white px-3 py-1.5 text-xs text-[#485D55]">
                      <span>{t("comparePage.signInToSaveShort")}</span>
                      <Link
                        to="/login"
                        state={{ from: id ? `/medicines/${id}/compare` : "/savings" }}
                        className="inline-flex min-h-[44px] items-center font-semibold text-[#145C46] hover:underline"
                      >
                        {t("nav.signIn")}
                      </Link>
                    </div>
                  )}
                  <Link
                    to="/savings"
                    className="inline-flex min-h-[44px] touch-manipulation items-center rounded-lg border border-[#C6D8CE] bg-[#EAF2ED] px-3.5 py-2 text-xs font-semibold text-[#145C46] transition-colors hover:bg-[#DCE9E1]"
                  >
                    {t("comparePage.openSavingsDashboard")}
                  </Link>
                </div>
              </div>

              {/* Visible Clinical Substitution Notice Beside Comparison Decisions */}
              <div className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3 text-xs text-[#8A4B12]">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">{t("comparePage.clinicalNoticeTitle")}</p>
                    <p className="leading-relaxed">{t("comparePage.clinicalNoticeShort")}</p>
                    {data.warnings.length > 0 && (
                      <ul className="list-disc space-y-0.5 pt-1 pl-4">
                        {data.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              <div aria-live="polite" className="sr-only">
                {saveAnnouncement}
              </div>

              {saveError && (
                <Alert variant="error" role="alert">
                  <AlertTitle>{t("comparePage.saveErrorTitle")}</AlertTitle>
                  <AlertDescription>{saveError}</AlertDescription>
                </Alert>
              )}

              {data.comparisons.length === 0 ? (
                <EmptyStateCard
                  title={t("comparePage.noExactTitle")}
                  description={t("comparePage.noExactDesc")}
                />
              ) : (
                <>
                  {maxComparableUnitPrice !== null && (
                    <p className="text-xs text-[#485D55]">{t("comparePage.unitBarScaleNote")}</p>
                  )}

                  {/* Desktop Comparison Table */}
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={compareTableCaptionId}
                    className="responsive-table-region hidden overflow-x-auto rounded-lg border border-[#D5E0DA] bg-white lg:block"
                  >
                    <Table>
                      <caption id={compareTableCaptionId} className="sr-only">
                        {t("comparePage.tableCaption", { brand: data.reference_brand_name })}
                      </caption>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("comparePage.colMedicine")}</TableHead>
                          <TableHead>{t("comparePage.colComposition")}</TableHead>
                          <TableHead>{t("comparePage.colPackSize")}</TableHead>
                          <TableHead>{t("comparePage.colPackPrice")}</TableHead>
                          <TableHead>{t("comparePage.colUnitPrice")}</TableHead>
                          <TableHead>{t("comparePage.colSavings")}</TableHead>
                          <TableHead>{t("comparePage.colVerification")}</TableHead>
                          <TableHead>{t("comparePage.colAction")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.comparisons.map((item) => {
                          const matchInfo = exactMatchById.get(item.candidate_id);
                          const compositionText = getCandidateComposition(
                            matchInfo,
                            t("common.compositionUnavailable")
                          );
                          const packText = formatPackLabel(item, t("common.unavailable"));
                          const savings = getSavingsSummary(item, intlLocale, t);
                          const barTone =
                            savings.kind === "positive"
                              ? "positive"
                              : savings.kind === "higher"
                                ? "higher"
                                : "equal";

                          return (
                            <TableRow key={item.candidate_id}>
                              <TableCell className="min-w-[200px] max-w-[260px] space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <CategoryBadge category={item.category} />
                                </div>
                                <p>
                                  <Link
                                    to={`/medicines/${item.candidate_id}`}
                                    className="font-semibold text-[#172F27] hover:text-[#145C46] hover:underline"
                                  >
                                    {item.brand_name}
                                  </Link>
                                </p>
                                <p className="text-xs text-[#485D55]">
                                  {item.manufacturer_name || t("common.manufacturerUnavailable")}
                                </p>
                                {item.pack_size_note && (
                                  <p className="text-[11px] leading-snug text-[#485D55]">{item.pack_size_note}</p>
                                )}
                              </TableCell>

                              <TableCell className="min-w-[170px] max-w-[220px] space-y-1 text-xs">
                                <p className="font-medium leading-relaxed text-[#172F27]">{compositionText}</p>
                                {item.matching_reasons.length > 0 && (
                                  <p className="text-[11px] leading-snug text-[#485D55]">
                                    {item.matching_reasons[0]}
                                  </p>
                                )}
                              </TableCell>

                              <TableCell className="text-xs font-medium text-[#172F27] tabular-nums">
                                {packText}
                              </TableCell>

                              <TableCell className="font-medium tabular-nums text-[#172F27]">
                                {item.price_available ? item.price_display : t("common.unavailable")}
                              </TableCell>

                              <TableCell className="min-w-[130px] tabular-nums">
                                {item.unit_price !== null ? (
                                  <div>
                                    <p className="font-semibold text-[#172F27]">
                                      {formatLocalizedCurrency(
                                        item.unit_price,
                                        item.currency,
                                        intlLocale,
                                        t("common.unavailable"),
                                        4
                                      )}
                                    </p>
                                    {item.comparable && (
                                      <ProportionalPriceBar
                                        unitPrice={item.unit_price}
                                        maxUnitPrice={maxComparableUnitPrice}
                                        tone={barTone}
                                      />
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-[#485D55]">{t("common.unavailable")}</span>
                                )}
                              </TableCell>

                              <TableCell className="min-w-[140px] tabular-nums">
                                {savings.kind === "positive" && (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-[#145C46]">{savings.headline}</p>
                                    {savings.detailUnit && (
                                      <p className="text-xs text-[#485D55]">{savings.detailUnit}</p>
                                    )}
                                    {savings.detailPack && (
                                      <p className="text-[11px] text-[#485D55]">{savings.detailPack}</p>
                                    )}
                                  </div>
                                )}
                                {savings.kind === "higher" && (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-[#8A4B12]">{savings.headline}</p>
                                    {savings.detailUnit && (
                                      <p className="text-xs text-[#8A4B12]/90">{savings.detailUnit}</p>
                                    )}
                                    {savings.detailPack && (
                                      <p className="text-[11px] text-[#485D55]">{savings.detailPack}</p>
                                    )}
                                  </div>
                                )}
                                {savings.kind === "equal" && (
                                  <p className="text-xs font-medium text-[#485D55]">{savings.headline}</p>
                                )}
                                {savings.kind === "unavailable" && (
                                  <span className="text-xs text-[#485D55]">{savings.headline}</span>
                                )}
                              </TableCell>

                              <TableCell className="min-w-[140px] space-y-1 text-xs">
                                <div>
                                  <Badge variant={getVerificationBadgeVariant(item.verification_status, item.verified)}>
                                    {item.verified ? (
                                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    ) : (
                                      <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>
                                      {item.verified
                                        ? t("common.verified")
                                        : getLocalizedVerificationLabel(
                                            item.verification_status,
                                            t,
                                            t("common.unverified")
                                          )}
                                    </span>
                                  </Badge>
                                </div>
                                <p className="break-words text-[#172F27]">
                                  {item.source || t("common.sourceUnavailable")}
                                </p>
                                <p className="text-[#485D55]">
                                  {formatLocalizedDate(item.last_updated, intlLocale, t("common.dateUnavailable"))}
                                </p>
                              </TableCell>

                              <TableCell className="min-w-[145px] space-y-2">
                                {item.comparable ? (
                                  savedRecords[item.candidate_id] ? (
                                    <div className="space-y-1">
                                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#145C46]">
                                        <BookmarkCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                                        <span>{t("comparePage.saved")}</span>
                                      </span>
                                      <div>
                                        <Link
                                          to="/savings"
                                          className="text-xs font-semibold text-[#145C46] underline hover:text-[#0F4635]"
                                        >
                                          {t("comparePage.viewDashboard")}
                                        </Link>
                                      </div>
                                    </div>
                                  ) : !isAuthenticated ? (
                                    <Link
                                      to="/login"
                                      state={{ from: id ? `/medicines/${id}/compare` : "/savings" }}
                                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-3 py-1.5 text-center text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                                    >
                                      <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>{t("comparePage.signInToSave")}</span>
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
                                      <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>
                                        {savingCandidateId === item.candidate_id
                                          ? t("common.saving")
                                          : t("comparePage.saveComparison")}
                                      </span>
                                    </Button>
                                  )
                                ) : (
                                  <span className="block text-xs text-[#485D55]">{t("common.notComparable")}</span>
                                )}
                                <Link
                                  to={`/medicines/${item.candidate_id}`}
                                  className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[#145C46] hover:underline"
                                >
                                  {t("comparePage.viewMedicineDetails")}
                                  <span className="sr-only"> — {item.brand_name}</span>
                                </Link>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile & Narrow Tablet Vertically Stacked Cards */}
                  <ul className="grid list-none gap-4 p-0 lg:hidden">
                    {data.comparisons.map((item) => {
                      const matchInfo = exactMatchById.get(item.candidate_id);
                      const compositionText = getCandidateComposition(matchInfo, t("common.compositionUnavailable"));
                      const packText = formatPackLabel(item, t("common.unavailable"));
                      const savings = getSavingsSummary(item, intlLocale, t);
                      const barTone =
                        savings.kind === "positive"
                          ? "positive"
                          : savings.kind === "higher"
                            ? "higher"
                            : "equal";

                      return (
                        <li
                          key={item.candidate_id}
                          className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <CategoryBadge category={item.category} />
                            <Badge variant={getVerificationBadgeVariant(item.verification_status, item.verified)}>
                              {item.verified ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>
                                {item.verified
                                  ? t("common.verified")
                                  : getLocalizedVerificationLabel(
                                      item.verification_status,
                                      t,
                                      t("common.unverified")
                                    )}
                              </span>
                            </Badge>
                          </div>

                          <div className="space-y-1">
                            <h3 className="text-base font-semibold text-[#172F27]">
                              <Link to={`/medicines/${item.candidate_id}`} className="break-words hover:text-[#145C46] hover:underline">
                                {item.brand_name}
                              </Link>
                            </h3>
                            <p className="break-words text-xs font-medium text-[#172F27]">{compositionText}</p>
                            <p className="break-words text-xs text-[#485D55]">
                              {item.manufacturer_name || t("common.manufacturerUnavailable")}
                            </p>
                          </div>

                          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-[#D5E0DA]/70 bg-[#F6F8F5] p-3 text-xs">
                            <div>
                              <dt className="text-[#485D55]">{t("comparePage.colPackSize")}</dt>
                              <dd className="mt-0.5 break-words font-semibold text-[#172F27] tabular-nums">
                                {packText}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#485D55]">{t("comparePage.colPackPrice")}</dt>
                              <dd className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                                {item.price_available ? item.price_display : t("common.unavailable")}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#485D55]">{t("comparePage.colUnitPrice")}</dt>
                              <dd className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                                {item.unit_price !== null
                                  ? formatLocalizedCurrency(
                                      item.unit_price,
                                      item.currency,
                                      intlLocale,
                                      t("common.unavailable"),
                                      4
                                    )
                                  : t("common.unavailable")}
                                {item.comparable && (
                                  <ProportionalPriceBar
                                    unitPrice={item.unit_price}
                                    maxUnitPrice={maxComparableUnitPrice}
                                    tone={barTone}
                                  />
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#485D55]">{t("comparePage.colSavings")}</dt>
                              <dd className="mt-0.5 tabular-nums">
                                {savings.kind === "positive" && (
                                  <>
                                    <span className="block font-semibold text-[#145C46]">{savings.headline}</span>
                                    {savings.detailUnit && (
                                      <span className="block text-[11px] text-[#485D55]">{savings.detailUnit}</span>
                                    )}
                                  </>
                                )}
                                {savings.kind === "higher" && (
                                  <>
                                    <span className="block font-semibold text-[#8A4B12]">{savings.headline}</span>
                                    {savings.detailUnit && (
                                      <span className="block text-[11px] text-[#8A4B12]/90">{savings.detailUnit}</span>
                                    )}
                                  </>
                                )}
                                {savings.kind !== "positive" && savings.kind !== "higher" && (
                                  <span className="font-medium text-[#485D55]">{savings.headline}</span>
                                )}
                              </dd>
                            </div>
                            <div className="col-span-2 border-t border-[#D5E0DA]/70 pt-2">
                              <dt className="inline text-[#485D55]">{t("comparePage.colSourceDate")}: </dt>
                              <dd className="inline font-medium text-[#172F27]">
                                {item.source || t("common.sourceUnavailable")} &middot;{" "}
                                {formatLocalizedDate(item.last_updated, intlLocale, t("common.dateUnavailable"))}
                              </dd>
                            </div>
                          </dl>

                          {item.pack_size_note && <p className="text-xs text-[#485D55]">{item.pack_size_note}</p>}

                          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            {item.comparable ? (
                              savedRecords[item.candidate_id] ? (
                                <Link
                                  to="/savings"
                                  className="inline-flex min-h-[44px] flex-1 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-[#C6D8CE] bg-[#EAF2ED] px-3.5 py-2 text-xs font-semibold text-[#145C46]"
                                >
                                  <BookmarkCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span>{t("comparePage.savedMobileLink")}</span>
                                </Link>
                              ) : !isAuthenticated ? (
                                <Link
                                  to="/login"
                                  state={{ from: id ? `/medicines/${id}/compare` : "/savings" }}
                                  className="inline-flex min-h-[48px] flex-1 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-3.5 py-2 text-xs font-semibold text-[#172F27] hover:bg-[#EAF2ED]"
                                >
                                  <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span>{t("comparePage.signInToSave")}</span>
                                </Link>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="default"
                                  disabled={savingCandidateId === item.candidate_id}
                                  onClick={() => handleSaveComparison(item.candidate_id)}
                                  className="flex-1"
                                >
                                  <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span>
                                    {savingCandidateId === item.candidate_id
                                      ? t("common.saving")
                                      : t("comparePage.saveComparison")}
                                  </span>
                                </Button>
                              )
                            ) : (
                              <span className="inline-flex min-h-[44px] flex-1 items-center text-xs text-[#485D55]">
                                {t("common.notComparable")}
                              </span>
                            )}
                            <Link
                              to={`/medicines/${item.candidate_id}`}
                              className="inline-flex min-h-[44px] touch-manipulation items-center justify-center rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] px-4 py-2 text-xs font-semibold text-[#145C46] hover:bg-[#EAF2ED]"
                            >
                              {t("comparePage.viewMedicineDetails")}
                              <span className="sr-only"> — {item.brand_name}</span>
                            </Link>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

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
                            ? t("comparePage.loadingMore")
                            : t("comparePage.loadMoreExact", { count: data.comparisons.length })}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Section 2: Non-Equivalent Formulations & Therapeutic Alternatives */}
            <section className="space-y-4 border-t border-[#D5E0DA] pt-6" aria-labelledby="non-equivalent-heading">
              <div>
                <h2 id="non-equivalent-heading" className="text-xl font-bold text-[#172F27]">
                  {t("comparePage.nonEquivalentTitle")}
                </h2>
                <p className="mt-1 text-sm text-[#485D55]">{t("comparePage.nonEquivalentDesc")}</p>
              </div>

              {nonEquivalentItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#C6D8CE] bg-white p-5 text-sm text-[#485D55]">
                  {t("comparePage.noNonEquivalent")}
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {nonEquivalentItems.map((alt) => (
                    <article
                      key={alt.candidate_id}
                      className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <MatchClassificationBadge classification={alt.classification} />
                        <CategoryBadge category={alt.category} />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-[#172F27]">
                          <Link
                            to={`/medicines/${alt.candidate_id}`}
                            className="break-words hover:text-[#145C46] hover:underline"
                          >
                            {alt.brand_name}
                          </Link>
                        </h3>
                        <p className="break-words text-xs text-[#485D55]">
                          {alt.manufacturer_name || t("common.manufacturerUnavailable")} &middot;{" "}
                          {alt.dosage_form || t("common.formUnavailable")} &middot;{" "}
                          {alt.strength || t("common.strengthUnavailable")}
                        </p>
                      </div>

                      {alt.professional_review_required && (
                        <div className="flex items-center gap-1.5 rounded bg-[#FBF4EC] px-2.5 py-1.5 text-xs font-medium text-[#8A4B12]">
                          <ShieldAlert className="h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
                          <span>{t("comparePage.reviewRequiredWarning")}</span>
                        </div>
                      )}

                      {alt.mismatches.length > 0 && (
                        <div className="text-xs">
                          <p className="font-semibold text-[#172F27]">{t("comparePage.mismatchesHeading")}</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#485D55]">
                            {alt.mismatches.map((m, idx) => (
                              <li key={idx}>{m}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {alt.matching_reasons.length > 0 && (
                        <div className="text-xs">
                          <p className="font-semibold text-[#172F27]">{t("comparePage.sharedHeading")}</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#485D55]">
                            {alt.matching_reasons.map((r, idx) => (
                              <li key={idx}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Section 3: Government Scheme & Pharmacy Locator Details (Below Main Comparison) */}
            <section
              aria-labelledby={schemesSectionId}
              className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
            >
              <h2 id={schemesSectionId} className="text-base font-semibold text-[#172F27] sm:text-lg">
                {t("comparePage.jaSchemeTitle")}
              </h2>
              <p className="max-w-3xl text-sm leading-relaxed text-[#485D55]">
                {t("comparePage.jaSchemeBody")}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <a
                  href={OFFICIAL_PMBJP_KENDRA_LOCATOR_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg bg-[#145C46] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F4635]"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("comparePage.jaSchemeKendraLink")}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("schemesPage.opensNewTabSr")}</span>
                </a>
                <Link
                  to={buildPharmacyFinderPath({
                    medicineName: data.reference_brand_name,
                    janAushadhi: data.jan_aushadhi_available,
                  })}
                  className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-4 py-2 text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                >
                  <span>{t("comparePage.findPharmacyCta")}</span>
                </Link>
                <Link
                  to="/schemes"
                  className="inline-flex min-h-[44px] touch-manipulation items-center rounded-lg border border-[#C6D8CE] bg-[#EAF2ED] px-4 py-2 text-xs font-semibold text-[#145C46] transition-colors hover:bg-[#DCE9E1]"
                >
                  {t("comparePage.jaSchemeGuideLink")}
                </Link>
              </div>
            </section>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
