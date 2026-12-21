import { ArrowLeft, ArrowRight, Building2, CheckCircle2, ExternalLink, FlaskConical, ShieldAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLanguage } from "@/i18n";
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import { fetchMedicineDetail } from "@/lib/api";
import type { MedicineDetailResponse } from "@/types/medicine";

export function MedicineDetailsPage() {
  const { intlLocale, t } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const compositionCaptionId = useId();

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

  return (
    <PageLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/search"
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-emerald-800 hover:text-emerald-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t("detailsPage.backToSearch")}</span>
          </Link>

          {medicine && (
            <Link
              to={`/medicines/${medicine.id}/compare`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <span>{t("detailsPage.compareCta")}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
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
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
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
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
              {t("detailsPage.heading")}
            </h1>
            <EmptyStateCard
              title={t("detailsPage.notFoundTitle")}
              description={t("detailsPage.notFoundDesc")}
            />
          </>
        )}

        {!loading && !error && medicine && (
          <div className="space-y-6">
            {/* Overview Header Card */}
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CategoryBadge category={medicine.category} />
                      {medicine.is_discontinued && <Badge variant="amber">{t("common.discontinued")}</Badge>}
                      {medicine.jan_aushadhi_code && (
                        <Badge variant="slate">{t("detailsPage.pmbiCode", { code: medicine.jan_aushadhi_code })}</Badge>
                      )}
                    </div>
                    <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                      {medicine.brand_name}
                    </h1>
                    <p className="flex items-center gap-2 text-sm text-slate-600">
                      <Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      <span>
                        {t("detailsPage.manufacturer")}{" "}
                        <strong className="text-slate-900">
                          {medicine.manufacturer?.name ?? medicine.manufacturer_name ?? t("common.dataUnavailable")}
                        </strong>
                        {medicine.manufacturer?.country ? ` (${medicine.manufacturer.country})` : ""}
                      </span>
                    </p>
                  </div>
                </div>
              </CardHeader>

              <CardContent>
                <dl className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">{t("detailsPage.dosageForm")}</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">
                      {medicine.dosage_form || t("common.unavailable")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">{t("detailsPage.route")}</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">{medicine.route || t("common.unavailable")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">{t("detailsPage.combinedStrength")}</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">{medicine.strength || t("common.unavailable")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">{t("detailsPage.packSize")}</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">
                      {medicine.pack_label || t("common.unavailable")}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            {/* Active Composition Table */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <FlaskConical className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                  <span>{t("detailsPage.compositionTitle")}</span>
                </CardTitle>
                <CardDescription>
                  {t("detailsPage.compositionSubtitle")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {medicine.ingredients.length === 0 ? (
                  <Alert variant="warning">
                    <AlertTitle>{t("detailsPage.noCompositionTitle")}</AlertTitle>
                    <AlertDescription>
                      {t("detailsPage.noCompositionDesc")}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={compositionCaptionId}
                    className="overflow-x-auto rounded-lg border border-slate-200"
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
                            <TableCell className="tabular-nums text-slate-500">{ing.display_order}</TableCell>
                            <TableCell className="font-semibold text-slate-900">{ing.ingredient_name}</TableCell>
                            <TableCell className="text-slate-600">{ing.normalized_name}</TableCell>
                            <TableCell className="font-medium tabular-nums text-slate-900">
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
              </CardContent>
            </Card>

            {/* Price & Provenance Cards */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">{t("detailsPage.priceTitle")}</CardTitle>
                  <CardDescription>
                    {t("detailsPage.priceSubtitle")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {medicine.prices.length === 0 ? (
                    <Alert variant="info">
                      <AlertTitle>{t("detailsPage.noPriceTitle")}</AlertTitle>
                      <AlertDescription>{t("detailsPage.noPriceDesc")}</AlertDescription>
                    </Alert>
                  ) : (
                    <div className="space-y-3">
                      {medicine.prices.map((price) => (
                        <div key={price.id} className="rounded-xl border border-slate-200 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-lg font-bold text-slate-900 tabular-nums">
                              {formatLocalizedCurrency(
                                price.selling_price ?? price.mrp,
                                price.currency,
                                intlLocale,
                                t("common.unavailable")
                              )}
                            </span>
                            {price.verified ? (
                              <Badge variant="emerald">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t("common.verifiedPrice")}</span>
                              </Badge>
                            ) : (
                              <Badge variant="amber">
                                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{getLocalizedVerificationLabel(price.verification_status, t, t("common.unverified"))}</span>
                              </Badge>
                            )}
                          </div>

                          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                            <div>
                              <dt className="text-slate-500">{t("detailsPage.mrp")}</dt>
                              <dd className="font-medium text-slate-900 tabular-nums">
                                {formatLocalizedCurrency(price.mrp, price.currency, intlLocale, t("common.unavailable"))}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("detailsPage.unitPrice")}</dt>
                              <dd className="font-medium text-slate-900 tabular-nums">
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
                              <dt className="text-slate-500">{t("detailsPage.source")}</dt>
                              <dd className="font-medium text-slate-900">{price.source}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("detailsPage.lastUpdated")}</dt>
                              <dd className="font-medium text-slate-900">
                                {formatLocalizedDate(price.last_updated, intlLocale, t("common.dateUnavailable"))}
                              </dd>
                            </div>
                          </dl>

                          {price.source_url && (
                            <a
                              href={price.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                            >
                              <span>{t("detailsPage.sourceReference")}</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">{t("detailsPage.provenanceTitle")}</CardTitle>
                  <CardDescription>{t("detailsPage.provenanceSubtitle")}</CardDescription>
                </CardHeader>
                <CardContent>
                  {medicine.sources.length === 0 ? (
                    <p className="text-sm text-slate-600">{t("detailsPage.noProvenance")}</p>
                  ) : (
                    <ul className="space-y-3">
                      {medicine.sources.map((src) => (
                        <li key={src.id} className="rounded-xl border border-slate-200 p-4 text-sm">
                          <p className="font-semibold text-slate-900">{src.source_name}</p>
                          <dl className="mt-2 grid gap-1 text-xs text-slate-600">
                            <div>
                              <dt className="inline text-slate-500">{t("detailsPage.recordId")} </dt>
                              <dd className="inline font-medium text-slate-800">
                                {src.source_record_id || t("common.unavailable")}
                              </dd>
                            </div>
                            <div>
                              <dt className="inline text-slate-500">{t("detailsPage.licence")} </dt>
                              <dd className="inline font-medium text-slate-800">
                                {src.licence || t("common.unspecified")}
                              </dd>
                            </div>
                            <div>
                              <dt className="inline text-slate-500">{t("detailsPage.imported")} </dt>
                              <dd className="inline font-medium text-slate-800">
                                {formatLocalizedDate(src.imported_at, intlLocale, t("common.dateUnavailable"))}
                              </dd>
                            </div>
                          </dl>
                          {src.source_url && (
                            <a
                              href={src.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                            >
                              <span>{t("detailsPage.openSourceLink")}</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
