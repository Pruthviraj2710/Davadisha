import { ArrowRight, Building2, FlaskConical, Pill } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { MedicineSearchBar } from "@/components/medicine/MedicineSearchBar";
import { EmptyStateCard, ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { searchMedicines } from "@/lib/api";
import { formatCompositionLine } from "@/lib/format";
import type { MedicineSearchResponse } from "@/types/medicine";

const CATEGORY_FILTERS = [
  { value: "all", label: "All Sources" },
  { value: "jan_aushadhi", label: "Jan Aushadhi (PMBI)" },
  { value: "generic", label: "Generic" },
  { value: "branded", label: "Branded" },
];

export function SearchResultsPage() {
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
      ? `Search: ${query.trim()} | DavaDisha`
      : "Search Medicines | DavaDisha";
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

  return (
    <PageLayout>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Search Medicines
          </h1>
          <p className="text-sm text-slate-600">
            Search real imported records by brand name, Jan Aushadhi code, or active pharmaceutical ingredient.
          </p>
        </div>

        <Card>
          <CardContent className="space-y-4 p-5 sm:p-6">
            <MedicineSearchBar
              initialQuery={query}
              onSearch={(q) => updateParams({ q, page: 1 })}
              buttonLabel="Search"
            />

            <fieldset aria-labelledby={filterLegendId} className="pt-1">
              <legend id={filterLegendId} className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                Filter by catalog category
              </legend>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_FILTERS.map((opt) => {
                  const active = category === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateParams({ category: opt.value, page: 1 })}
                      className={
                        active
                          ? "min-h-[38px] rounded-full border border-emerald-700 bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                          : "min-h-[38px] rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        {!query.trim() && (
          <EmptyStateCard
            title="Enter a medicine or active ingredient"
            description="Search for a branded drug (such as Dolo 650 or Augmentin 625) or an active salt (such as Paracetamol or Metformin) to view catalog results."
          />
        )}

        {query.trim() && loading && <LoadingCardGrid count={6} />}

        {query.trim() && !loading && Boolean(error) && (
          <ErrorStateCard
            title="Medicine search failed"
            error={error}
            onRetry={() => runSearch()}
          />
        )}

        {query.trim() && !loading && !error && data && data.items.length === 0 && (
          <EmptyStateCard
            title={`No medicines found for "${query.trim()}"`}
            description="Try checking the spelling, searching by the primary active ingredient name, or resetting category filters."
            actionLabel={category !== "all" ? "Reset filters" : undefined}
            onAction={category !== "all" ? () => updateParams({ category: "all", page: 1 }) : undefined}
          />
        )}

        {query.trim() && !loading && !error && data && data.items.length > 0 && (
          <section aria-label="Search results" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600" role="status">
              <p>
                Showing <strong className="text-slate-900 tabular-nums">{data.items.length}</strong> of{" "}
                <strong className="text-slate-900 tabular-nums">{data.total.toLocaleString("en-IN")}</strong> matches
                for <strong className="text-slate-900">&ldquo;{data.query}&rdquo;</strong>
              </p>
              <span className="text-xs text-slate-500 tabular-nums">Page {data.page}</span>
            </div>

            <div className="grid gap-4">
              {data.items.map((med) => {
                const mfgName = med.manufacturer?.name ?? med.manufacturer_name ?? "Manufacturer unavailable";
                const composition = formatCompositionLine(med.ingredients, med.composition_summary);
                return (
                  <Card key={med.id} className="transition-colors hover:border-emerald-300">
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <CardTitle className="text-lg text-slate-900">
                            <Link to={`/medicines/${med.id}`} className="hover:text-emerald-800 hover:underline">
                              {med.brand_name}
                            </Link>
                          </CardTitle>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              <span>{mfgName}</span>
                            </span>
                            {med.jan_aushadhi_code && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                                PMBI #{med.jan_aushadhi_code}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <CategoryBadge category={med.category} />
                          {med.is_discontinued && <Badge variant="amber">Discontinued</Badge>}
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      <dl className="grid gap-3 rounded-lg bg-slate-50 p-3.5 text-sm sm:grid-cols-3">
                        <div>
                          <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Composition</span>
                          </dt>
                          <dd className="mt-1 font-medium text-slate-900">{composition}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-slate-500">Strength</dt>
                          <dd className="mt-1 font-medium text-slate-900">{med.strength || "Strength unavailable"}</dd>
                        </div>
                        <div>
                          <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                            <Pill className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Dosage Form</span>
                          </dt>
                          <dd className="mt-1 font-medium text-slate-900">
                            {med.dosage_form || "Dosage form unavailable"}
                            {med.route ? ` (${med.route})` : ""}
                          </dd>
                        </div>
                      </dl>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-slate-600">
                          Pack: <span className="font-medium text-slate-800">{med.pack_label || "Unavailable"}</span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Link
                            to={`/medicines/${med.id}`}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                          >
                            Medicine Details
                          </Link>
                          <Link
                            to={`/medicines/${med.id}/compare`}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <span>Compare Alternatives</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {data.total > data.limit && (
              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => updateParams({ page: page - 1 })}
                >
                  Previous page
                </Button>
                <span className="text-xs text-slate-600 tabular-nums">
                  Page {page} of {Math.ceil(data.total / data.limit)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page * data.limit >= data.total}
                  onClick={() => updateParams({ page: page + 1 })}
                >
                  Next page
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
    </PageLayout>
  );
}
