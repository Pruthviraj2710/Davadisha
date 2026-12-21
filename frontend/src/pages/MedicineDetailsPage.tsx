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
import { fetchMedicineDetail } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import type { MedicineDetailResponse } from "@/types/medicine";

export function MedicineDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const compositionCaptionId = useId();

  const [medicine, setMedicine] = useState<MedicineDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadDetail = (signal?: AbortSignal) => {
    if (!id) {
      setError(new Error("Missing medicine ID."));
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
      ? `${medicine.brand_name} | DavaDisha`
      : "Medicine Details | DavaDisha";
  }, [medicine]);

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
            <span>Back to search</span>
          </Link>

          {medicine && (
            <Link
              to={`/medicines/${medicine.id}/compare`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <span>Compare Equivalents &amp; Prices</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>

        {loading && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="sr-only">
              Loading medicine details
            </h1>
            <LoadingCardGrid count={2} />
          </>
        )}

        {!loading && Boolean(error) && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
              Medicine Details
            </h1>
            <ErrorStateCard
              title="Unable to load medicine details"
              error={error}
              onRetry={() => loadDetail()}
            />
          </>
        )}

        {!loading && !error && !medicine && (
          <>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
              Medicine Details
            </h1>
            <EmptyStateCard
              title="Medicine record not found"
              description="No medicine record matched the requested identifier in the database."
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
                      {medicine.is_discontinued && <Badge variant="amber">Discontinued</Badge>}
                      {medicine.jan_aushadhi_code && (
                        <Badge variant="slate">PMBI Code: {medicine.jan_aushadhi_code}</Badge>
                      )}
                    </div>
                    <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                      {medicine.brand_name}
                    </h1>
                    <p className="flex items-center gap-2 text-sm text-slate-600">
                      <Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      <span>
                        Manufacturer:{" "}
                        <strong className="text-slate-900">
                          {medicine.manufacturer?.name ?? medicine.manufacturer_name ?? "Data unavailable"}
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
                    <dt className="text-xs font-medium text-slate-500">Dosage Form</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">
                      {medicine.dosage_form || "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Administration Route</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">{medicine.route || "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Combined Strength</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">{medicine.strength || "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Pack Size</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">
                      {medicine.pack_label || "Unavailable"}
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
                  <span>Active Pharmaceutical Composition</span>
                </CardTitle>
                <CardDescription>
                  All recorded active ingredients, normalized names, and strengths.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {medicine.ingredients.length === 0 ? (
                  <Alert variant="warning">
                    <AlertTitle>Composition unavailable</AlertTitle>
                    <AlertDescription>
                      No active ingredient records are available for this product. Exact equivalence cannot be
                      confirmed without complete composition data.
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
                        Active ingredients for {medicine.brand_name}
                      </caption>
                      <TableHeader>
                        <TableRow>
                          <TableHead>#</TableHead>
                          <TableHead>Ingredient</TableHead>
                          <TableHead>Normalized Name</TableHead>
                          <TableHead>Strength &amp; Unit</TableHead>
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
                                  : "Strength unavailable")}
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
                  <CardTitle className="text-lg">Verified Price Information</CardTitle>
                  <CardDescription>
                    Recorded prices with verification status, source, and last updated date.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {medicine.prices.length === 0 ? (
                    <Alert variant="info">
                      <AlertTitle>Price unavailable</AlertTitle>
                      <AlertDescription>No price records exist for this medicine in PostgreSQL.</AlertDescription>
                    </Alert>
                  ) : (
                    <div className="space-y-3">
                      {medicine.prices.map((price) => (
                        <div key={price.id} className="rounded-xl border border-slate-200 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-lg font-bold text-slate-900 tabular-nums">
                              {formatCurrency(price.selling_price ?? price.mrp, price.currency)}
                            </span>
                            {price.verified ? (
                              <Badge variant="emerald">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Verified Price</span>
                              </Badge>
                            ) : (
                              <Badge variant="amber">
                                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{price.verification_status}</span>
                              </Badge>
                            )}
                          </div>

                          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                            <div>
                              <dt className="text-slate-500">MRP</dt>
                              <dd className="font-medium text-slate-900 tabular-nums">
                                {formatCurrency(price.mrp, price.currency)}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Unit Price</dt>
                              <dd className="font-medium text-slate-900 tabular-nums">
                                {formatCurrency(price.price_per_unit, price.currency, 4)}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Source</dt>
                              <dd className="font-medium text-slate-900">{price.source}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Last Updated</dt>
                              <dd className="font-medium text-slate-900">{formatDate(price.last_updated)}</dd>
                            </div>
                          </dl>

                          {price.source_url && (
                            <a
                              href={price.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                            >
                              <span>Source reference</span>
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
                  <CardTitle className="text-lg">Catalog Provenance</CardTitle>
                  <CardDescription>Original dataset sources linked to this record.</CardDescription>
                </CardHeader>
                <CardContent>
                  {medicine.sources.length === 0 ? (
                    <p className="text-sm text-slate-600">No source provenance metadata recorded.</p>
                  ) : (
                    <ul className="space-y-3">
                      {medicine.sources.map((src) => (
                        <li key={src.id} className="rounded-xl border border-slate-200 p-4 text-sm">
                          <p className="font-semibold text-slate-900">{src.source_name}</p>
                          <dl className="mt-2 grid gap-1 text-xs text-slate-600">
                            <div>
                              <dt className="inline text-slate-500">Record ID: </dt>
                              <dd className="inline font-medium text-slate-800">{src.source_record_id || "Unavailable"}</dd>
                            </div>
                            <div>
                              <dt className="inline text-slate-500">Licence: </dt>
                              <dd className="inline font-medium text-slate-800">{src.licence || "Unspecified"}</dd>
                            </div>
                            <div>
                              <dt className="inline text-slate-500">Imported: </dt>
                              <dd className="inline font-medium text-slate-800">{formatDate(src.imported_at)}</dd>
                            </div>
                          </dl>
                          {src.source_url && (
                            <a
                              href={src.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                            >
                              <span>Open source link</span>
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
