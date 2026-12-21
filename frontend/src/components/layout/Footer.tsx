import { useLanguage } from "@/i18n";

export function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="mt-16 border-t border-slate-200 bg-slate-50/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="font-medium text-slate-800">{t("footer.tagline")}</p>
        <p className="max-w-xl leading-relaxed">
          <strong className="text-slate-700">{t("footer.clinicalNoticeLabel")}</strong>{" "}
          {t("footer.clinicalNotice")}
        </p>
      </div>
    </footer>
  );
}
