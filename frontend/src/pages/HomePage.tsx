import { ArrowRight, FileUp, Landmark, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { MedicineSearchBar } from "@/components/medicine/MedicineSearchBar";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { useLanguage } from "@/i18n";
import { formatLocalizedNumber, getLocalizedPopularCategory } from "@/i18n/helpers";
import { fetchPopularCategories } from "@/lib/api";
import type { PopularCategoryItem } from "@/types/medicine";

export function HomePage() {
  const { intlLocale, t } = useLanguage();
  const [categories, setCategories] = useState<PopularCategoryItem[]>([]);
  const [catLoading, setCatLoading] = useState(true);
  const [catError, setCatError] = useState<unknown>(null);

  const loadCategories = (signal?: AbortSignal, forceRefresh = false) => {
    setCatLoading(true);
    setCatError(null);
    fetchPopularCategories(signal, forceRefresh)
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
      {/* Balanced Two-Column Desktop Hero (stacked cleanly on mobile) */}
      <section aria-labelledby="main-heading" className="grid gap-6 lg:grid-cols-12 lg:items-start lg:gap-10">
        <div className="space-y-3 lg:col-span-5 lg:pt-1">
          <h1 id="main-heading" tabIndex={-1} className="dd-hero-title font-bold text-[#172F27]">
            {t("home.heroTitle")}
          </h1>
          <p className="text-base leading-relaxed text-[#485D55]">
            {t("home.heroSubtitle")}
          </p>
        </div>

        <div className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5 lg:col-span-7">
          <MedicineSearchBar />

          <div className="flex flex-col gap-3 border-t border-[#D5E0DA] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-[#172F27]">{t("home.ocrTitle")}</h2>
              <p className="text-xs leading-relaxed text-[#485D55]">{t("home.ocrSubtitle")}</p>
            </div>
            <Link
              to="/prescription"
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#145C46] bg-[#EAF2ED] px-4 py-2 text-sm font-semibold text-[#145C46] transition-colors hover:bg-[#DCE9E1]"
            >
              <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("home.ocrButton")}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Medicine Categories Directory (clean, factual, no decorative labels or numbering) */}
      <section className="mt-10 border-t border-[#D5E0DA] pt-8" aria-labelledby="categories-heading">
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2.5 lg:col-span-4">
            <h2 id="categories-heading" className="text-xl font-bold tracking-tight text-[#172F27] sm:text-2xl">
              {t("home.categoriesHeading")}
            </h2>
            <p className="text-sm leading-relaxed text-[#485D55]">{t("home.categoriesSubheading")}</p>
            <div>
              <Link
                to="/search"
                className="inline-flex min-h-[48px] items-center gap-2 text-sm font-semibold text-[#145C46] underline-offset-4 hover:underline"
              >
                <span>{t("home.exploreCatalog")}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-8">
            {catLoading && <LoadingCardGrid count={4} />}

            {!catLoading && Boolean(catError) && (
              <ErrorStateCard
                title={t("home.categoriesErrorTitle")}
                error={catError}
                onRetry={() => loadCategories(undefined, true)}
              />
            )}

            {!catLoading && !catError && categories.length === 0 && (
              <div className="rounded-lg border border-dashed border-[#6E857D] bg-white p-5 text-sm text-[#485D55]">
                {t("home.categoriesEmpty")}
              </div>
            )}

            {!catLoading && !catError && categories.length > 0 && (
              <ul className="grid divide-y divide-[#D5E0DA] overflow-hidden rounded-lg border border-[#D5E0DA] bg-white sm:grid-cols-2 sm:divide-y-0">
                {categories.map((cat) => {
                  const localizedCat = getLocalizedPopularCategory(cat.slug, cat.label, cat.description, t);
                  return (
                    <li
                      key={cat.slug}
                      className="border-[#D5E0DA] sm:odd:border-r sm:[&:nth-child(n+3)]:border-t"
                    >
                      <Link
                        to={`/search?q=${encodeURIComponent(cat.query)}`}
                        className="flex min-h-[48px] h-full flex-col justify-between gap-3 p-4 transition-colors hover:bg-[#EAF2ED]/60 sm:p-5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-base font-bold text-[#172F27]">{localizedCat.label}</h3>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                          </div>
                          <p className="text-sm leading-relaxed text-[#485D55]">{localizedCat.description}</p>
                        </div>
                        <p className="text-xs font-semibold tabular-nums text-[#145C46]">
                          {cat.medicine_count !== null
                            ? t("home.recordsCount", { count: formatLocalizedNumber(cat.medicine_count, intlLocale) })
                            : t("home.viewMedicines")}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Pharmacy Finder & Government Schemes */}
      <section className="mt-10 border-t border-[#D5E0DA] pt-8" aria-labelledby="public-access-heading">
        <div className="mb-5">
          <h2 id="public-access-heading" className="text-xl font-bold tracking-tight text-[#172F27] sm:text-2xl">
            {t("home.accessHeading")}
          </h2>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-5 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6 lg:col-span-6">
            <div className="space-y-2.5">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#D5E0DA] bg-[#F6F8F5] text-[#145C46]">
                <MapPin className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-[#172F27]">{t("home.pharmacyBandTitle")}</h3>
              <p className="text-sm leading-relaxed text-[#485D55]">{t("home.pharmacyBandDesc")}</p>
            </div>
            <div>
              <Link
                to="/pharmacies"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#145C46] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
              >
                <span>{t("home.pharmacyBandCta")}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-5 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] p-5 sm:p-6 lg:col-span-6">
            <div className="space-y-2.5">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#B8CEC2] bg-white text-[#8A4B12]">
                <Landmark className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-[#172F27]">{t("home.schemesBandTitle")}</h3>
              <p className="text-sm leading-relaxed text-[#485D55]">{t("home.schemesBandDesc")}</p>
            </div>
            <div>
              <Link
                to="/schemes"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#145C46] bg-white px-4 py-2 text-sm font-semibold text-[#145C46] transition-colors hover:bg-[#F6F8F5]"
              >
                <span>{t("home.schemesBandCta")}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* How DavaDisha Works */}
      <section className="mt-10 border-t border-[#D5E0DA] pt-8" aria-labelledby="how-it-works-heading">
        <div className="mb-5">
          <h2 id="how-it-works-heading" className="text-xl font-bold tracking-tight text-[#172F27] sm:text-2xl">
            {t("home.howItWorksHeading")}
          </h2>
          <p className="mt-1 text-sm text-[#485D55]">{t("home.howItWorksSubheading")}</p>
        </div>

        <ol className="grid divide-y divide-[#D5E0DA] rounded-lg border border-[#D5E0DA] bg-white md:grid-cols-3 md:divide-x md:divide-y-0">
          <li className="space-y-1.5 p-5 sm:p-6">
            <h3 className="text-base font-bold text-[#172F27]">{t("home.step1Title")}</h3>
            <p className="text-sm leading-relaxed text-[#485D55]">{t("home.step1Desc")}</p>
          </li>
          <li className="space-y-1.5 p-5 sm:p-6">
            <h3 className="text-base font-bold text-[#172F27]">{t("home.step2Title")}</h3>
            <p className="text-sm leading-relaxed text-[#485D55]">{t("home.step2Desc")}</p>
          </li>
          <li className="space-y-1.5 p-5 sm:p-6">
            <h3 className="text-base font-bold text-[#172F27]">{t("home.step3Title")}</h3>
            <p className="text-sm leading-relaxed text-[#485D55]">{t("home.step3Desc")}</p>
          </li>
        </ol>
      </section>
    </PageLayout>
  );
}
