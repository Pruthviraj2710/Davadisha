import { ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { MedicineSearchBar } from "@/components/medicine/MedicineSearchBar";
import { EmptyStateCard, ErrorStateCard, LoadingResultRows } from "@/components/medicine/StatusStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import {
  formatLocalizedCurrency,
  formatLocalizedNumber,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import { searchMedicines } from "@/lib/api";
import { formatCompositionLine } from "@/lib/format";
import type { MedicineSearchResponse, MedicineSummary } from "@/types/medicine";

const CATEGORY_FILTER_KEYS = [
  { value: "all", labelKey: "category.all" as const },
  { value: "jan_aushadhi", labelKey: "category.jan_aushadhi" as const },
  { value: "generic", labelKey: "category.generic" as const },
  { value: "branded", labelKey: "category.branded" as const },
];

function formatPackText(med: MedicineSummary, unavailableLabel: string): string {
  if (med.pack_label?.trim()) return med.pack_label;
  if (med.pack_size !== null && med.pack_size !== undefined && String(med.pack_size).trim()) {
    return med.pack_unit ? `${med.pack_size} ${med.pack_unit}` : String(med.pack_size);
  }
  return unavailableLabel;
}

function getPriceVerificationBadgeVariant(status: string | null | undefined, verified: boolean) {
  if (verified) return "emerald" as const;
  if (status === "deprecated") return "slate" as const;
  return "amber" as const;
}

export function SearchResultsPage() {
  const { intlLocale, t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const category = searchParams.get("category") ?? "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const filterLegendId = useId();

  const [data, setData] = useState<MedicineSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const runSearch = (signal?: AbortSignal) => {
    if (!query.trim()) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    searchMedicines({ query, category, page, limit: 20 }, signal)
      .then((res) => {
        if (!signal?.aborted) {
          setData(res);
        }
      })
      .catch((err) => {
        if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setError(err);
      })
      .finally(() => {
        if (!signal?.aborted) {
          setLoading(false);
        }
      });
  };

  useEffect(() => {
    document.title = query.trim()
      ? t("searchPage.pageTitleQuery", { query: query.trim() })
      : t("searchPage.pageTitleDefault");
  }, [query, t]);

  useEffect(() => {
    const controller = new AbortController();
    runSearch(controller.signal);
    return () => controller.abort();
  }, [query, category, page]);

  const updateParams = (next: { q?: string; category?: string; page?: number }) => {
    const updated = new URLSearchParams(searchParams);
    if (next.q !== undefined) {
      if (next.q.trim()) updated.set("q", next.q.trim());
      else updated.delete("q");
    }
    if (next.category !== undefined) {
      if (next.category === "all") updated.delete("category");
      else updated.set("category", next.category);
    }
    if (next.page !== undefined) {
      if (next.page <= 1) updated.delete("page");
      else updated.set("page", String(next.page));
    }
    setSearchParams(updated);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <PageLayout>
      <div className="space-y-6 sm:space-y-8">
        <header className="space-y-2">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
          >
            {t("searchPage.heading")}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-[#485D55] sm:text-base">
            {t("searchPage.subheading")}
          </p>
        </header>

        <section
          aria-label={t("searchPage.heading")}
          className="rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-6"
        >
          <div className="space-y-5">
            <MedicineSearchBar
              initialQuery={query}
              onSearch={(q) => updateParams({ q, page: 1 })}
              buttonLabel={t("searchPage.searchButton")}
            />

            <fieldset aria-labelledby={filterLegendId} className="border-t border-[#D5E0DA]/80 pt-4">
              <legend
                id={filterLegendId}
                className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#485D55]"
              >
                {t("searchPage.filterLegend")}
              </legend>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_FILTER_KEYS.map((opt) => {
                  const active = category === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateParams({ category: opt.value, page: 1 })}
                      className={
                        active
                          ? "min-h-[44px] touch-manipulation rounded-full border border-[#145C46] bg-[#145C46] px-4 py-2 text-xs font-semibold text-white transition-colors"
                          : "min-h-[44px] touch-manipulation rounded-full border border-[#6E857D] bg-white px-4 py-2 text-xs font-medium text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                      }
                    >
                      {t(opt.labelKey)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
        </section>

        {!query.trim() && (
          <EmptyStateCard
            title={t("searchPage.emptyPromptTitle")}
            description={t("searchPage.emptyPromptDesc")}
          />
        )}

        {query.trim() && loading && <LoadingResultRows count={6} />}

        {query.trim() && !loading && Boolean(error) && (
          <ErrorStateCard
            title={t("searchPage.errorTitle")}
            error={error ? getLocalizedApiErrorMessage(error, t) : error}
            onRetry={() => runSearch()}
          />
        )}

        {query.trim() && !loading && !error && data && data.items.length === 0 && (
          <div className="space-y-4">
            {data.did_you_mean && data.did_you_mean.length > 0 && (
              <section
                aria-label={t("searchPage.didYouMeanPrompt")}
                className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] p-4 sm:p-5"
              >
                <p className="text-sm font-semibold text-[#8A4B12]">{t("searchPage.didYouMeanPrompt")}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {data.did_you_mean.map((hint) => (
                    <button
                      key={`${hint.kind}-${hint.text}`}
                      type="button"
                      onClick={() => updateParams({ q: hint.text, page: 1 })}
                      className="inline-flex min-h-[44px] touch-manipulation items-center gap-2 rounded-lg border border-[#E3C8AE] bg-white px-3.5 py-2 text-sm font-semibold text-[#145C46] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                    >
                      <span>{hint.label}</span>
                      <span className="rounded bg-[#F6F8F5] px-1.5 py-0.5 text-xs font-medium text-[#485D55]">
                        {hint.kind === "ingredient" ? t("searchBar.kindIngredient") : t("searchBar.kindBrand")}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-[#8A4B12]">{t("searchPage.didYouMeanSafety")}</p>
              </section>
            )}
            <EmptyStateCard
              title={t("searchPage.noResultsTitle", { query: query.trim() })}
              description={t("searchPage.noResultsDesc")}
              actionLabel={category !== "all" ? t("common.resetFilters") : undefined}
              onAction={category !== "all" ? () => updateParams({ category: "all", page: 1 }) : undefined}
            />
          </div>
        )}

        {query.trim() && !loading && !error && data && data.items.length > 0 && (
          <section aria-label={t("searchPage.resultsAria")} className="space-y-4">
            <div
              className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#D5E0DA] pb-3 text-sm text-[#485D55]"
              role="status"
            >
              <p className="break-words">
                {t("searchPage.showingPrefix")}{" "}
                <strong className="font-semibold text-[#172F27] tabular-nums">
                  {formatLocalizedNumber(data.items.length, intlLocale)}
                </strong>{" "}
                {t("searchPage.showingOf")}{" "}
                <strong className="font-semibold text-[#172F27] tabular-nums">
                  {formatLocalizedNumber(data.total, intlLocale)}
                </strong>{" "}
                {t("searchPage.showingMatchesFor")}{" "}
                <strong className="font-semibold text-[#172F27]">&ldquo;{data.query}&rdquo;</strong>
              </p>
              <span className="text-xs font-medium text-[#485D55] tabular-nums">
                {t("common.pageOf", {
                  page: formatLocalizedNumber(data.page, intlLocale),
                  total: formatLocalizedNumber(totalPages, intlLocale),
                })}
              </span>
            </div>

            <ul className="list-none space-y-3 p-0">
              {data.items.map((med) => {
                const mfgName =
                  med.manufacturer?.name ?? med.manufacturer_name ?? t("common.manufacturerUnavailable");
                const rawComp = formatCompositionLine(med.ingredients, med.composition_summary);
                const composition =
                  rawComp === "Composition unavailable" ? t("common.compositionUnavailable") : rawComp;
                const packText = formatPackText(med, t("common.unavailable"));
                const activePrice = med.current_price;
                const listedAmount = activePrice ? (activePrice.selling_price ?? activePrice.mrp) : null;
                const hasListedPrice = listedAmount !== null && listedAmount !== undefined && listedAmount !== "";
                const showMrpReference =
                  Boolean(activePrice?.mrp) &&
                  Boolean(activePrice?.selling_price) &&
                  Number(activePrice?.mrp) !== Number(activePrice?.selling_price);

                return (
                  <li
                    key={med.id}
                    className="rounded-lg border border-[#D5E0DA] bg-white p-4 transition-colors hover:border-[#6E857D] sm:p-5"
                  >
                    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-center lg:gap-5">
                      {/* Identity & Composition */}
                      <div className="min-w-0 space-y-1.5 lg:col-span-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <CategoryBadge category={med.category} />
                          {med.jan_aushadhi_code && (
                            <span className="rounded bg-[#F6F8F5] px-2 py-0.5 font-mono text-xs text-[#485D55] ring-1 ring-inset ring-[#D5E0DA]">
                              PMBI #{med.jan_aushadhi_code}
                            </span>
                          )}
                          {med.is_discontinued && <Badge variant="amber">{t("common.discontinued")}</Badge>}
                        </div>

                        <h2 className="text-base font-semibold leading-snug text-[#172F27] sm:text-lg">
                          <Link
                            to={`/medicines/${med.id}`}
                            className="break-words transition-colors hover:text-[#145C46] hover:underline"
                          >
                            {med.brand_name}
                          </Link>
                        </h2>

                        <p className="break-words text-sm leading-relaxed text-[#172F27]">
                          <span className="font-medium text-[#485D55]">{t("searchPage.composition")}: </span>
                          <span>{composition}</span>
                        </p>

                        <p className="break-words text-xs text-[#485D55]">
                          <span>{t("searchPage.manufacturerLabel")}: </span>
                          <span className="font-medium text-[#172F27]">{mfgName}</span>
                        </p>
                      </div>

                      {/* Formulation Specs */}
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-[#D5E0DA]/80 pt-3 text-xs sm:grid-cols-3 lg:col-span-3 lg:grid-cols-2 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                        <div className="min-w-0">
                          <dt className="text-[#485D55]">{t("searchPage.strength")}</dt>
                          <dd className="mt-0.5 break-words font-semibold text-[#172F27] tabular-nums">
                            {med.strength || t("common.strengthUnavailable")}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[#485D55]">{t("searchPage.dosageForm")}</dt>
                          <dd className="mt-0.5 break-words font-semibold text-[#172F27]">
                            {med.dosage_form || t("common.dosageFormUnavailable")}
                            {med.route ? ` (${med.route})` : ""}
                          </dd>
                        </div>
                        <div className="col-span-2 min-w-0 sm:col-span-1 lg:col-span-2">
                          <dt className="text-[#485D55]">{t("searchPage.packSizeLabel")}</dt>
                          <dd className="mt-0.5 break-words font-semibold text-[#172F27] tabular-nums">
                            {packText}
                          </dd>
                        </div>
                      </dl>

                      {/* Listed Price & Verification Status */}
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[#D5E0DA]/80 pt-3 lg:col-span-2 lg:flex-col lg:items-start lg:gap-1.5 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-medium text-[#485D55]">{t("searchPage.listedPrice")}</p>
                          {activePrice && hasListedPrice ? (
                            <div className="space-y-0.5">
                              <p className="text-base font-bold text-[#172F27] tabular-nums sm:text-lg">
                                {formatLocalizedCurrency(
                                  listedAmount,
                                  activePrice.currency,
                                  intlLocale,
                                  t("common.priceUnavailable")
                                )}
                              </p>
                              {showMrpReference && (
                                <p className="text-xs text-[#485D55] tabular-nums">
                                  {t("searchPage.mrpReference", {
                                    price: formatLocalizedCurrency(
                                      activePrice.mrp,
                                      activePrice.currency,
                                      intlLocale,
                                      t("common.unavailable")
                                    ),
                                  })}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-sm font-medium text-[#485D55]">{t("common.priceUnavailable")}</p>
                          )}
                        </div>

                        {activePrice && (
                          <Badge
                            variant={getPriceVerificationBadgeVariant(
                              activePrice.verification_status,
                              activePrice.verified
                            )}
                          >
                            {activePrice.verified ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {activePrice.verified
                                ? t("verification.verified")
                                : getLocalizedVerificationLabel(
                                    activePrice.verification_status,
                                    t,
                                    t("verification.unverified")
                                  )}
                            </span>
                          </Badge>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex flex-col gap-2 sm:flex-row lg:col-span-2 lg:flex-col lg:items-stretch">
                        <Link
                          to={`/medicines/${med.id}`}
                          className="inline-flex min-h-[44px] w-full touch-manipulation items-center justify-center rounded-lg bg-[#145C46] px-3.5 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
                        >
                          {t("searchPage.medicineDetails")}
                          <span className="sr-only"> — {med.brand_name}</span>
                        </Link>
                        <Link
                          to={`/medicines/${med.id}/compare`}
                          className="inline-flex min-h-[44px] w-full touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-3.5 py-2 text-center text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED] sm:text-sm"
                        >
                          <span>{t("searchPage.compareAlternatives")}</span>
                          <span className="sr-only"> — {med.brand_name}</span>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {data.total > data.limit && (
              <nav
                aria-label={t("searchPage.paginationAria")}
                className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D5E0DA] pt-5"
              >
                <Button
                  variant="outline"
                  size="default"
                  disabled={page <= 1}
                  onClick={() => updateParams({ page: page - 1 })}
                >
                  {t("common.previousPage")}
                </Button>
                <span className="text-sm font-medium text-[#485D55] tabular-nums">
                  {t("common.pageOf", {
                    page: formatLocalizedNumber(page, intlLocale),
                    total: formatLocalizedNumber(totalPages, intlLocale),
                  })}
                </span>
                <Button
                  variant="outline"
                  size="default"
                  disabled={page * data.limit >= data.total}
                  onClick={() => updateParams({ page: page + 1 })}
                >
                  {t("common.nextPage")}
                </Button>
              </nav>
            )}
          </section>
        )}
      </div>
    </PageLayout>
  );
}
