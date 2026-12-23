import {
  CheckCircle2,
  ExternalLink,
  MapPin,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { GOVERNMENT_SCHEMES } from "@/data/schemes";
import { useLanguage } from "@/i18n";

export function SchemesPage() {
  const { t } = useLanguage();

  useEffect(() => {
    document.title = t("schemesPage.pageTitle");
  }, [t]);

  return (
    <PageLayout>
      <div className="space-y-6 sm:space-y-8">
        <header className="max-w-3xl space-y-2">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
          >
            {t("schemesPage.heading")}
          </h1>
          <p className="text-sm leading-relaxed text-[#485D55] sm:text-base">{t("schemesPage.subheading")}</p>
        </header>

        {/* Independent Informational & Privacy Banner */}
        <div className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3.5 text-xs text-[#8A4B12] sm:text-sm">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t("schemesPage.independenceNoticeTitle")}</p>
              <p className="leading-relaxed">{t("schemesPage.privacyBannerBody")}</p>
            </div>
          </div>
        </div>

        {/* Quick Scheme Jump Links */}
        <nav aria-label={t("schemesPage.jumpNavAria")} className="flex flex-wrap gap-2">
          {GOVERNMENT_SCHEMES.map((scheme) => (
            <a
              key={scheme.id}
              href={`#scheme-${scheme.id}`}
              className="inline-flex min-h-[44px] touch-manipulation items-center rounded-lg border border-[#C6D8CE] bg-white px-4 py-2 text-sm font-semibold text-[#145C46] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
            >
              {scheme.shortCode}
            </a>
          ))}
        </nav>

        {/* Editorial Scheme Articles */}
        <div className="space-y-6">
          {GOVERNMENT_SCHEMES.map((scheme) => {
            const isPmbjp = scheme.id === "pmbjp";
            const headingId = `scheme-heading-${scheme.id}`;
            const helplineTel = scheme.helplineNumber.replace(/[^+\d]/g, "");

            return (
              <article
                key={scheme.id}
                id={`scheme-${scheme.id}`}
                aria-labelledby={headingId}
                className="rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-8"
              >
                {/* Editorial Header */}
                <div className="space-y-2 border-b border-[#D5E0DA] pb-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        isPmbjp
                          ? "rounded-full border border-[#B8CEC2] bg-[#EAF2ED] px-2.5 py-0.5 text-xs font-semibold text-[#145C46]"
                          : "rounded-full border border-[#D5E0DA] bg-[#F6F8F5] px-2.5 py-0.5 text-xs font-semibold text-[#172F27]"
                      }
                    >
                      {scheme.shortCode}
                    </span>
                    <span className="text-xs text-[#485D55]">
                      <strong className="font-semibold text-[#172F27]">
                        {t("schemesPage.implementingAgencyLabel")}
                      </strong>{" "}
                      {t(scheme.agencyKey)}
                    </span>
                  </div>
                  <h2 id={headingId} className="text-xl font-bold leading-snug text-[#172F27] sm:text-2xl">
                    {t(scheme.nameKey)}
                  </h2>
                  <p className="max-w-3xl text-sm leading-relaxed text-[#485D55] sm:text-base">
                    {t(scheme.subtitleKey)}
                  </p>
                </div>

                {/* Editorial Body & Official Access Rail */}
                <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:gap-8">
                  <div className="space-y-6 lg:col-span-8">
                    <section className="space-y-1.5">
                      <h3 className="text-base font-semibold text-[#172F27]">{t("schemesPage.sectionPurpose")}</h3>
                      <p className="text-sm leading-relaxed text-[#485D55] sm:text-base">{t(scheme.purposeKey)}</p>
                    </section>

                    <section className="space-y-2.5">
                      <h3 className="text-base font-semibold text-[#172F27]">{t("schemesPage.sectionBenefits")}</h3>
                      <ul className="list-none space-y-2 p-0 text-sm leading-relaxed text-[#172F27]">
                        {scheme.benefitKeys.map((key) => (
                          <li key={key} className="flex items-start gap-2.5">
                            <CheckCircle2
                              className="mt-0.5 h-4 w-4 shrink-0 text-[#145C46]"
                              aria-hidden="true"
                            />
                            <span>{t(key)}</span>
                          </li>
                        ))}
                      </ul>
                    </section>

                    <section className="space-y-2">
                      <h3 className="text-base font-semibold text-[#172F27]">
                        {t("schemesPage.sectionEligibility")}
                      </h3>
                      <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#485D55]">
                        {scheme.eligibilityKeys.map((key) => (
                          <li key={key}>{t(key)}</li>
                        ))}
                      </ul>
                    </section>

                    <section className="space-y-2">
                      <h3 className="text-base font-semibold text-[#172F27]">{t("schemesPage.sectionAccess")}</h3>
                      <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[#485D55]">
                        {scheme.accessStepKeys.map((key) => (
                          <li key={key}>{t(key)}</li>
                        ))}
                      </ol>
                    </section>

                    <section className="space-y-2 rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] p-4">
                      <h3 className="text-sm font-semibold text-[#8A4B12]">
                        {t("schemesPage.sectionLimitations")}
                      </h3>
                      <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[#8A4B12] sm:text-sm">
                        {scheme.limitationKeys.map((key) => (
                          <li key={key}>{t(key)}</li>
                        ))}
                      </ul>
                    </section>
                  </div>

                  {/* Side Rail: Official Government Portals & Helpline */}
                  <div className="space-y-4 border-t border-[#D5E0DA] pt-5 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                    <a
                      href={scheme.primaryAction.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={
                        isPmbjp
                          ? "inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#145C46] px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
                          : "inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#172F27] px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#145C46]"
                      }
                    >
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t(scheme.primaryAction.labelKey)}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="sr-only">{t("schemesPage.opensNewTabSr")}</span>
                    </a>

                    {/* Helpline Callout */}
                    <div className="space-y-1.5 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#485D55]">
                        <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#145C46]" aria-hidden="true" />
                        <span>{t("schemesPage.helplineLabel")}</span>
                      </p>
                      <p>
                        <a
                          href={`tel:${helplineTel}`}
                          className="inline-flex min-h-[44px] items-center text-xl font-bold text-[#172F27] tabular-nums hover:text-[#145C46] hover:underline"
                        >
                          {scheme.helplineNumber}
                        </a>
                      </p>
                      <p className="text-xs leading-relaxed text-[#485D55]">{t(scheme.helplineHoursKey)}</p>
                    </div>

                    {/* Verified Government Portals */}
                    <div className="space-y-2 rounded-lg border border-[#D5E0DA] bg-white p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#485D55]">
                        {t("schemesPage.sectionSources")}
                      </h3>
                      <ul className="list-none space-y-1.5 p-0 text-xs sm:text-sm">
                        {scheme.officialSources.map((src) => (
                          <li key={src.href}>
                            <a
                              href={src.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[#145C46] underline decoration-[#B8CEC2] underline-offset-2 hover:text-[#0F4635]"
                            >
                              <span className="break-words">
                                {t(src.labelKey)} ({src.domainLabel})
                              </span>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="sr-only">{t("schemesPage.opensNewTabSr")}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Bottom Verification Reminder & Cross Links */}
        <section className="flex flex-col gap-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#145C46]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#172F27]">{t("schemesPage.footerNoteTitle")}</p>
              <p className="max-w-3xl text-xs leading-relaxed text-[#485D55] sm:text-sm">
                {t("schemesPage.footerNoteBody")}
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row">
            <Link
              to="/pharmacies"
              className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg border border-[#6E857D] bg-white px-4 py-2 text-center text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
            >
              {t("schemesPage.pharmacyFinderCta")}
            </Link>
            <Link
              to="/search"
              className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg bg-[#145C46] px-4 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
            >
              {t("schemesPage.searchMedicinesCta")}
            </Link>
          </div>
        </section>
      </div>
    </PageLayout>
  );
}
