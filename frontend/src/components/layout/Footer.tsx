import { Link } from "react-router-dom";

import { BrandMark } from "@/components/layout/BrandMark";
import { useLanguage } from "@/i18n";

export function Footer() {
  const { t } = useLanguage();

  const links = [
    { to: "/search", label: t("nav.searchMedicines") },
    { to: "/prescription", label: t("nav.prescriptionOcr") },
    { to: "/pharmacies", label: t("nav.pharmacies") },
    { to: "/schemes", label: t("nav.schemes") },
    { to: "/savings", label: t("nav.savingsDashboard") },
  ] as const;

  return (
    <footer className="mt-16 border-t border-[#D5E0DA] bg-[#EAF2ED]">
      <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-12">
        <div className="space-y-3 lg:col-span-4">
          <BrandMark />
          <p className="max-w-xs text-sm leading-relaxed text-[#485D55]">
            {t("footer.tagline")}
          </p>
        </div>

        <nav aria-label={t("footer.exploreHeading")} className="space-y-2 lg:col-span-3">
          <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[#172F27]">
            {t("footer.exploreHeading")}
          </h2>
          <ul className="space-y-0.5">
            {links.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="inline-flex min-h-[48px] items-center text-sm font-medium text-[#145C46] underline-offset-4 hover:underline"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-2.5 lg:col-span-5">
          <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[#172F27]">
            {t("footer.safetyHeading")}
          </h2>
          <p className="text-sm leading-relaxed text-[#485D55]">
            <strong className="font-semibold text-[#172F27]">{t("footer.clinicalNoticeLabel")}</strong>{" "}
            {t("footer.clinicalNotice")}
          </p>
          <p className="border-t border-[#D5E0DA] pt-2.5 text-xs font-medium text-[#485D55]">
            {t("footer.privacyNote")}
          </p>
        </div>
      </div>
    </footer>
  );
}
