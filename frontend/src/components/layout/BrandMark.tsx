import { useLanguage } from "@/i18n";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  const { t } = useLanguage();

  return (
    <span className="inline-flex items-center gap-2 sm:gap-3">
      {/* Geometric Disha (compass needle + clinical cross balance) emblem */}
      <svg
        width="38"
        height="38"
        viewBox="0 0 38 38"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="h-8 w-8 shrink-0 sm:h-[38px] sm:w-[38px]"
      >
        <rect width="38" height="38" rx="8" fill="#145C46" />
        <rect x="1.5" y="1.5" width="35" height="35" rx="6.5" stroke="#2B7A62" strokeWidth="1" />
        {/* Balanced clinical cross bars */}
        <path
          d="M19 8.5V29.5M8.5 19H29.5"
          stroke="#EAF2ED"
          strokeOpacity="0.28"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {/* Compass needle ("Disha") tilted neatly along 45deg axis */}
        <path d="M25.5 12.5L21 21L12.5 25.5L17 17L25.5 12.5Z" fill="#FFFFFF" />
        <path d="M25.5 12.5L21 21L17 17L25.5 12.5Z" fill="#F2DEC8" />
        <circle cx="19" cy="19" r="2.1" fill="#8A4B12" />
      </svg>

      <span className="flex flex-col">
        <span className="text-[17px] font-bold leading-none tracking-[-0.025em] text-[#172F27] sm:text-[19px]">
          {t("common.appName")}
        </span>
        {!compact && (
          <span className="mt-1 text-[11px] font-medium leading-none tracking-[0.01em] text-[#485D55]">
            {t("common.brandSubtitle")}
          </span>
        )}
      </span>
    </span>
  );
}
