import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, MapPin, ShieldAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLanguage } from "@/i18n";
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import { fetchMedicineDetail } from "@/lib/api";
import { formatCompositionLine } from "@/lib/format";
import { buildPharmacyFinderPath } from "@/lib/pharmacyLinks";
import type { MedicineDetailResponse, MedicinePriceItem } from "@/types/medicine";

function getPackSizeDisplay(medicine: MedicineDetailResponse, unavailableLabel: string): string {
  if (medicine.pack_label?.trim()) return medicine.pack_label;
  if (medicine.pack_size !== null && medicine.pack_size !== undefined && String(medicine.pack_size).trim()) {
    return medicine.pack_unit ? `${medicine.pack_size} ${medicine.pack_unit}` : String(medicine.pack_size);
  }
  return unavailableLabel;
}

function selectPrimaryPrice(medicine: MedicineDetailResponse): MedicinePriceItem | null {
  if (medicine.current_price) return medicine.current_price;
  const active = medicine.prices.filter((p) => p.verification_status !== "deprecated");
  return active.find((p) => p.is_current) ?? active[0] ?? medicine.prices[0] ?? null;
}

function verificationBadgeVariant(price: MedicinePriceItem) {
  if (price.verified) return "emerald" as const;
  if (price.verification_status === "deprecated") return "slate" as const;
  return "amber" as const;
}

export function MedicineDetailsPage() {
  const { intlLocale, t } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const compositionCaptionId = useId();
  const compositionHeadingId = useId();
  const pricesHeadingId = useId();
  const provenanceHeadingId = useId();

  const [medicine, setMedicine] = useState<MedicineDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadDetail = (signal?: AbortSignal) => {
    if (!id) {
      setError(new Error(t("detailsPage.missingIdError")));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    fetchMedicineDetail(id, signal)
      .then((res) => setMedicine(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    document.title = medicine
      ? t("detailsPage.pageTitleMedicine", { brand: medicine.brand_name })
      : t("detailsPage.pageTitleDefault");
  }, [medicine, t]);

  useEffect(() => {
    const controller = new AbortController();
    loadDetail(controller.signal);
    return () => controller.abort();
  }, [id]);

  const rawComposition = medicine
    ? formatCompositionLine(medicine.ingredients, medicine.composition_summary)
    : "";
  const compositionSummary =
    !medicine || rawComposition === "Composition unavailable"
      ? t("common.compositionUnavailable")
      : rawComposition;
  const primaryPrice = medicine ? selectPrimaryPrice(medicine) : null;
  const packDisplay = medicine ? getPackSizeDisplay(medicine, t("common.unavailable")) : "";

  return (
    <PageLayout>
      <div className="space-y-6 sm:space-y-8">
        <div>
          <Link
            to="/search"
            className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 text-sm font-semibold text-[#145C46] hover:underline"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("detailsPage.backToSearch")}</span>
          </Link>
        </div>

        {loading && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="sr-only">
              {t("detailsPage.loadingHeading")}
            </h1>
            <LoadingCardGrid count={2} />
          </>
        )}

        {!loading && Boolean(error) && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-[#172F27]">
              {t("detailsPage.heading")}
            </h1>
            <ErrorStateCard
              title={t("detailsPage.errorTitle")}
              error={error ? getLocalizedApiErrorMessage(error, t) : error}
              onRetry={() => loadDetail()}
            />
          </>
        )}

        {!loading && !error && !medicine && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-[#172F27]">
              {t("detailsPage.heading")}
            </h1>
            <EmptyStateCard
              title={t("detailsPage.notFoundTitle")}
              description={t("detailsPage.notFoundDesc")}
            />
          </>
        )}

        {!loading && !error && medicine && (
          <div className="space-y-6 sm:space-y-8">
            {/* Compact Medicine Overview & Prominent Price Panel */}
            <section
              aria-labelledby="main-heading"
              className="rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
            >
              <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
                {/* Left: Identity, Composition & Formulation Specs */}
                <div className="min-w-0 space-y-4 lg:col-span-8">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CategoryBadge category={medicine.category} />
                      {medicine.jan_aushadhi_code && (
                        <Badge variant="slate">{t("detailsPage.pmbiCode", { code: medicine.jan_aushadhi_code })}</Badge>
                      )}
                      {medicine.is_discontinued && <Badge variant="amber">{t("common.discontinued")}</Badge>}
                    </div>

                    <h1
                      id="main-heading"
                      tabIndex={-1}
                      className="break-words text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
                    >
                      {medicine.brand_name}
                    </h1>

                    <div className="space-y-1 text-sm text-[#485D55]">
                      <p className="break-words text-[#172F27]">
                        <span className="font-medium text-[#485D55]">{t("detailsPage.activeComposition")}: </span>
                        <span className="font-semibold">{compositionSummary}</span>
                      </p>
                      <p className="break-words">
                        <span>{t("detailsPage.manufacturer")} </span>
                        <strong className="font-semibold text-[#172F27]">
                          {medicine.manufacturer?.name ?? medicine.manufacturer_name ?? t("common.dataUnavailable")}
                        </strong>
                        {medicine.manufacturer?.country ? ` (${medicine.manufacturer.country})` : ""}
                      </p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 rounded-lg border border-[#D5E0DA]/80 bg-[#F6F8F5] p-3.5 text-sm sm:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-[#485D55]">{t("detailsPage.combinedStrength")}</dt>
                      <dd className="mt-1 break-words font-semibold text-[#172F27] tabular-nums">
                        {medicine.strength || t("common.unavailable")}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-[#485D55]">{t("detailsPage.dosageForm")}</dt>
                      <dd className="mt-1 break-words font-semibold text-[#172F27]">
                        {medicine.dosage_form || t("common.unavailable")}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-[#485D55]">{t("detailsPage.packSize")}</dt>
                      <dd className="mt-1 break-words font-semibold text-[#172F27] tabular-nums">{packDisplay}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-[#485D55]">{t("detailsPage.route")}</dt>
                      <dd className="mt-1 break-words font-semibold text-[#172F27]">
                        {medicine.route || t("common.unavailable")}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Right: Listed Price, Verification & Primary/Secondary Actions */}
                <div className="min-w-0 space-y-4 border-t border-[#D5E0DA] pt-4 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  {primaryPrice ? (
                    <div className="space-y-3 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-[#485D55]">{t("detailsPage.listedPackPrice")}</p>
                          <p className="mt-0.5 text-2xl font-bold text-[#172F27] tabular-nums">
                            {formatLocalizedCurrency(
                              primaryPrice.selling_price ?? primaryPrice.mrp,
                              primaryPrice.currency,
                              intlLocale,
                              t("common.unavailable")
                            )}
                          </p>
                        </div>

                        <Badge variant={verificationBadgeVariant(primaryPrice)}>
                          {primaryPrice.verified ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {primaryPrice.verified
                              ? t("common.verifiedPrice")
                              : getLocalizedVerificationLabel(
                                  primaryPrice.verification_status,
                                  t,
                                  t("common.unverified")
                                )}
                          </span>
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-t border-[#D5E0DA] pt-2.5 text-xs">
                        <div>
                          <p className="text-[#485D55]">{t("detailsPage.unitPrice")}</p>
                          <p className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                            {primaryPrice.price_per_unit !== null && primaryPrice.price_per_unit !== undefined
                              ? `${formatLocalizedCurrency(
                                  primaryPrice.price_per_unit,
                                  primaryPrice.currency,
                                  intlLocale,
                                  t("common.unavailable"),
                                  4
                                )} / ${medicine.pack_unit || t("common.unit")}`
                              : t("common.unavailable")}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#485D55]">{t("detailsPage.mrp")}</p>
                          <p className="mt-0.5 font-semibold text-[#172F27] tabular-nums">
                            {formatLocalizedCurrency(
                              primaryPrice.mrp,
                              primaryPrice.currency,
                              intlLocale,
                              t("common.unavailable")
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1 border-t border-[#D5E0DA] pt-2.5 text-xs text-[#485D55]">
                        <p className="break-words">
                          <span>{t("detailsPage.source")}: </span>
                          <span className="font-medium text-[#172F27]">{primaryPrice.source}</span>
                        </p>
                        <p>
                          <span>{t("detailsPage.lastUpdated")}: </span>
                          <span className="font-medium text-[#172F27]">
                            {formatLocalizedDate(primaryPrice.last_updated, intlLocale, t("common.dateUnavailable"))}
                          </span>
                        </p>
                        {primaryPrice.source_url && (
                          <a
                            href={primaryPrice.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 pt-0.5 font-semibold text-[#145C46] hover:underline"
                          >
                            <span>{t("detailsPage.sourceReference")}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="sr-only">{t("common.opensNewTabSr")}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  ) : (
                    <Alert variant="info">
                      <AlertTitle>{t("detailsPage.noPriceTitle")}</AlertTitle>
                      <AlertDescription>{t("detailsPage.noPriceDesc")}</AlertDescription>
                    </Alert>
                  )}

                  <div className="flex flex-col gap-2.5">
                    <Link
                      to={`/medicines/${medicine.id}/compare`}
                      className="inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#145C46] px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
                    >
                      <span>{t("detailsPage.compareCta")}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </Link>
                    <Link
                      to={buildPharmacyFinderPath({
                        medicineName: medicine.brand_name,
                        janAushadhi: medicine.category === "jan_aushadhi",
                      })}
                      className="inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-[#6E857D] bg-white px-4 py-2.5 text-center text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                    >
                      <MapPin className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                      <span>{t("detailsPage.findPharmacyCta")}</span>
                    </Link>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 1: Active Pharmaceutical Composition */}
            <section
              aria-labelledby={compositionHeadingId}
              className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
            >
              <div>
                <h2 id={compositionHeadingId} className="text-lg font-semibold text-[#172F27] sm:text-xl">
                  {t("detailsPage.compositionTitle")}
                </h2>
                <p className="mt-1 text-sm text-[#485D55]">{t("detailsPage.compositionSubtitle")}</p>
              </div>

              {medicine.ingredients.length === 0 ? (
                <Alert variant="warning">
                  <AlertTitle>{t("detailsPage.noCompositionTitle")}</AlertTitle>
                  <AlertDescription>{t("detailsPage.noCompositionDesc")}</AlertDescription>
                </Alert>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={compositionCaptionId}
                  className="overflow-x-auto rounded-lg border border-[#D5E0DA]"
                >
                  <Table>
                    <caption id={compositionCaptionId} className="sr-only">
                      {t("detailsPage.tableCaption", { brand: medicine.brand_name })}
                    </caption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("detailsPage.colIndex")}</TableHead>
                        <TableHead>{t("detailsPage.colIngredient")}</TableHead>
                        <TableHead>{t("detailsPage.colNormalized")}</TableHead>
                        <TableHead>{t("detailsPage.colStrengthUnit")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {medicine.ingredients.map((ing) => (
                        <TableRow key={`${ing.ingredient_id}-${ing.display_order}`}>
                          <TableCell className="tabular-nums text-[#485D55]">{ing.display_order}</TableCell>
                          <TableCell className="font-semibold text-[#172F27]">{ing.ingredient_name}</TableCell>
                          <TableCell className="text-[#485D55]">{ing.normalized_name}</TableCell>
                          <TableCell className="font-medium tabular-nums text-[#172F27]">
                            {ing.raw_strength_text ??
                              (ing.ingredient_strength !== null && ing.ingredient_strength !== undefined
                                ? `${ing.ingredient_strength}${ing.strength_unit ?? ""}`
                                : t("common.strengthUnavailable"))}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>

            {/* Section 2: All Recorded Prices & Catalog Provenance */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section
                aria-labelledby={pricesHeadingId}
                className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
              >
                <div>
                  <h2 id={pricesHeadingId} className="text-lg font-semibold text-[#172F27]">
                    {t("detailsPage.priceTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#485D55]">{t("detailsPage.priceSubtitle")}</p>
                </div>

                {medicine.prices.length === 0 ? (
                  <Alert variant="info">
                    <AlertTitle>{t("detailsPage.noPriceTitle")}</AlertTitle>
                    <AlertDescription>{t("detailsPage.noPriceDesc")}</AlertDescription>
                  </Alert>
                ) : (
                  <ul className="list-none divide-y divide-[#D5E0DA] border-t border-[#D5E0DA] p-0">
                    {medicine.prices.map((price) => (
                      <li key={price.id} className="space-y-2 py-3.5 first:pt-3 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-base font-bold text-[#172F27] tabular-nums">
                              {formatLocalizedCurrency(
                                price.selling_price ?? price.mrp,
                                price.currency,
                                intlLocale,
                                t("common.unavailable")
                              )}
                            </span>
                            {price.is_current && (
                              <span className="rounded bg-[#EAF2ED] px-2 py-0.5 text-[11px] font-semibold text-[#145C46]">
                                {t("detailsPage.currentPriceBadge")}
                              </span>
                            )}
                          </div>
                          <Badge variant={verificationBadgeVariant(price)}>
                            {price.verified ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {price.verified
                                ? t("common.verifiedPrice")
                                : getLocalizedVerificationLabel(price.verification_status, t, t("common.unverified"))}
                            </span>
                          </Badge>
                        </div>

                        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#485D55]">
                          <div>
                            <dt className="inline">{t("detailsPage.mrp")}: </dt>
                            <dd className="inline font-semibold text-[#172F27] tabular-nums">
                              {formatLocalizedCurrency(price.mrp, price.currency, intlLocale, t("common.unavailable"))}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">{t("detailsPage.unitPrice")}: </dt>
                            <dd className="inline font-semibold text-[#172F27] tabular-nums">
                              {formatLocalizedCurrency(
                                price.price_per_unit,
                                price.currency,
                                intlLocale,
                                t("common.unavailable"),
                                4
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">{t("detailsPage.source")}: </dt>
                            <dd className="inline font-medium text-[#172F27]">{price.source}</dd>
                          </div>
                          <div>
                            <dt className="inline">{t("detailsPage.lastUpdated")}: </dt>
                            <dd className="inline font-medium text-[#172F27]">
                              {formatLocalizedDate(price.last_updated, intlLocale, t("common.dateUnavailable"))}
                            </dd>
                          </div>
                        </dl>

                        {price.source_url && (
                          <a
                            href={price.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#145C46] hover:underline"
                          >
                            <span>{t("detailsPage.sourceReference")}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="sr-only">{t("common.opensNewTabSr")}</span>
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section
                aria-labelledby={provenanceHeadingId}
                className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
              >
                <div>
                  <h2 id={provenanceHeadingId} className="text-lg font-semibold text-[#172F27]">
                    {t("detailsPage.provenanceTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#485D55]">{t("detailsPage.provenanceSubtitle")}</p>
                </div>

                {medicine.sources.length === 0 ? (
                  <p className="text-sm text-[#485D55]">{t("detailsPage.noProvenance")}</p>
                ) : (
                  <ul className="list-none divide-y divide-[#D5E0DA] border-t border-[#D5E0DA] p-0">
                    {medicine.sources.map((src) => (
                      <li key={src.id} className="space-y-1.5 py-3.5 text-sm first:pt-3 last:pb-0">
                        <p className="font-semibold text-[#172F27]">{src.source_name}</p>
                        <dl className="grid gap-1 text-xs text-[#485D55]">
                          <div>
                            <dt className="inline">{t("detailsPage.recordId")} </dt>
                            <dd className="inline font-medium text-[#172F27]">
                              {src.source_record_id || t("common.unavailable")}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">{t("detailsPage.licence")} </dt>
                            <dd className="inline font-medium text-[#172F27]">
                              {src.licence || t("common.unspecified")}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">{t("detailsPage.imported")} </dt>
                            <dd className="inline font-medium text-[#172F27]">
                              {formatLocalizedDate(src.imported_at, intlLocale, t("common.dateUnavailable"))}
                            </dd>
                          </div>
                        </dl>
                        {src.source_url && (
                          <a
                            href={src.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#145C46] hover:underline"
                          >
                            <span>{t("detailsPage.openSourceLink")}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="sr-only">{t("common.opensNewTabSr")}</span>
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
