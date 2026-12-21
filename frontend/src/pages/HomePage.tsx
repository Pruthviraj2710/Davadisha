import {
  ArrowRight,
  BadgeIndianRupee,
  CheckCircle2,
  FileUp,
  FlaskConical,
  HeartPulse,
  Pill,
  Search,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { MedicineSearchBar } from "@/components/medicine/MedicineSearchBar";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/i18n";
import { formatLocalizedNumber, getLocalizedPopularCategory } from "@/i18n/helpers";
import { fetchPopularCategories } from "@/lib/api";
import type { PopularCategoryItem } from "@/types/medicine";

const CATEGORY_ICON_LIST = [HeartPulse, FlaskConical, Pill, Stethoscope];

export function HomePage() {
  const { intlLocale, t } = useLanguage();
  const [categories, setCategories] = useState<PopularCategoryItem[]>([]);
  const [catLoading, setCatLoading] = useState(true);
  const [catError, setCatError] = useState<unknown>(null);

  const loadCategories = (signal?: AbortSignal) => {
    setCatLoading(true);
    setCatError(null);
    fetchPopularCategories(signal)
      .then((res) => {
        setCategories(res.categories ?? []);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setCatError(err);
      })
      .finally(() => {
        setCatLoading(false);
      });
  };

  useEffect(() => {
    document.title = t("home.pageTitle");
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    loadCategories(controller.signal);
    return () => controller.abort();
  }, []);

  return (
    <PageLayout>
      {/* Hero Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <span>{t("home.heroBadge")}</span>
          </div>

          <div className="space-y-3">
            <h1
              id="main-heading"
              tabIndex={-1}
              className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl"
            >
              {t("home.heroTitle")}
            </h1>
            <p className="text-base leading-relaxed text-slate-600 sm:text-lg">
              {t("home.heroSubtitle")}
            </p>
          </div>

          <MedicineSearchBar />

          {/* Prescription Upload Entry Point */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 ring-1 ring-emerald-200">
                <FileUp className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{t("home.ocrTitle")}</h2>
                <p className="text-xs leading-relaxed text-slate-700">
                  {t("home.ocrSubtitle")}
                </p>
              </div>
            </div>
            <Link
              to="/prescription"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>{t("home.ocrButton")}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Popular Categories */}
      <section className="mt-12 space-y-5" aria-labelledby="categories-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="categories-heading" className="text-2xl font-bold tracking-tight text-slate-900">
              {t("home.categoriesHeading")}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("home.categoriesSubheading")}
            </p>
          </div>
          <Link
            to="/search"
            className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
          >
            <span>{t("home.exploreCatalog")}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {catLoading && <LoadingCardGrid count={4} />}

        {!catLoading && Boolean(catError) && (
          <ErrorStateCard
            title={t("home.categoriesErrorTitle")}
            error={catError}
            onRetry={() => loadCategories()}
          />
        )}

        {!catLoading && !catError && categories.length === 0 && (
          <Card className="border-dashed">
            <CardContent className="p-6 text-sm text-slate-600">
              {t("home.categoriesEmpty")}
            </CardContent>
          </Card>
        )}

        {!catLoading && !catError && categories.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {categories.map((cat, idx) => {
              const Icon = CATEGORY_ICON_LIST[idx % CATEGORY_ICON_LIST.length];
              const localizedCat = getLocalizedPopularCategory(cat.slug, cat.label, cat.description, t);
              return (
                <Link
                  key={cat.slug}
                  to={`/search?q=${encodeURIComponent(cat.query)}`}
                  className="group block rounded-xl focus-visible:outline-none"
                >
                  <Card className="h-full transition-colors group-hover:border-emerald-300 group-hover:bg-emerald-50/30">
                    <CardHeader className="space-y-2">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <CardTitle className="text-base">{localizedCat.label}</CardTitle>
                      <CardDescription>{localizedCat.description}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs font-medium text-emerald-800 tabular-nums">
                        {cat.medicine_count !== null
                          ? t("home.recordsCount", { count: formatLocalizedNumber(cat.medicine_count, intlLocale) })
                          : t("home.viewMedicines")}
                      </p>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* How It Works */}
      <section className="mt-14 space-y-5" aria-labelledby="how-it-works-heading">
        <div>
          <h2 id="how-it-works-heading" className="text-2xl font-bold tracking-tight text-slate-900">
            {t("home.howItWorksHeading")}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("home.howItWorksSubheading")}
          </p>
        </div>

        <ol className="grid gap-4 md:grid-cols-3">
          <li>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                    1
                  </span>
                  <Search className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                </div>
                <CardTitle className="pt-2 text-base">{t("home.step1Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  {t("home.step1Desc")}
                </p>
              </CardContent>
            </Card>
          </li>

          <li>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                    2
                  </span>
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                </div>
                <CardTitle className="pt-2 text-base">{t("home.step2Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  {t("home.step2Desc")}
                </p>
              </CardContent>
            </Card>
          </li>

          <li>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                    3
                  </span>
                  <BadgeIndianRupee className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                </div>
                <CardTitle className="pt-2 text-base">{t("home.step3Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  {t("home.step3Desc")}
                </p>
              </CardContent>
            </Card>
          </li>
        </ol>
      </section>
    </PageLayout>
  );
}
