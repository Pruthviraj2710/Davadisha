import { Activity, Globe, Menu, Pill, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link, NavLink } from "react-router-dom";

import { isSupportedLocale, SUPPORTED_LOCALES, useLanguage } from "@/i18n";
import { fetchHealth } from "@/lib/api";
import { cn } from "@/lib/utils";

type ApiConnectionState = "checking" | "connected" | "offline";

const HEALTH_CACHE_TTL_MS = 60_000;
let cachedHealthState: { status: Exclude<ApiConnectionState, "checking">; expiresAt: number } | null = null;
let inFlightHealthPromise: Promise<Exclude<ApiConnectionState, "checking">> | null = null;

function readFreshHealthState(): Exclude<ApiConnectionState, "checking"> | null {
  if (cachedHealthState && Date.now() < cachedHealthState.expiresAt) {
    return cachedHealthState.status;
  }
  return null;
}

function getSharedHealthState(): Promise<Exclude<ApiConnectionState, "checking">> {
  const cached = readFreshHealthState();
  if (cached) {
    return Promise.resolve(cached);
  }
  if (!inFlightHealthPromise) {
    inFlightHealthPromise = fetchHealth()
      .then((res): Exclude<ApiConnectionState, "checking"> =>
        res.status === "ok" && res.database === "connected" ? "connected" : "offline"
      )
      .catch((): Exclude<ApiConnectionState, "checking"> => "offline")
      .then((nextState) => {
        cachedHealthState = {
          status: nextState,
          expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
        };
        inFlightHealthPromise = null;
        return nextState;
      });
  }
  return inFlightHealthPromise;
}

export function Navbar() {
  const { locale, setLocale, t } = useLanguage();
  const langSelectId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiState, setApiState] = useState<ApiConnectionState>(() => readFreshHealthState() ?? "checking");

  useEffect(() => {
    let active = true;
    const cached = readFreshHealthState();
    if (cached) {
      setApiState(cached);
      return;
    }
    getSharedHealthState().then((nextState) => {
      if (active) {
        setApiState(nextState);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "inline-flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition-colors lg:px-3.5",
      isActive
        ? "bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-200"
        : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
    );

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <a
        href="#main-heading"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-emerald-700 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        {t("nav.skipToMain")}
      </a>

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2.5 text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Pill className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-lg font-bold leading-none tracking-tight text-slate-900">{t("common.appName")}</span>
            <span className="text-[11px] font-medium text-emerald-800">{t("common.brandSubtitle")}</span>
          </span>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium xl:inline-flex",
              apiState === "connected" && "border-emerald-200 bg-emerald-50 text-emerald-900",
              apiState === "offline" && "border-amber-200 bg-amber-50 text-amber-900",
              apiState === "checking" && "border-slate-200 bg-slate-50 text-slate-700"
            )}
          >
            <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {apiState === "connected" && t("nav.apiConnected")}
              {apiState === "offline" && t("nav.apiOffline")}
              {apiState === "checking" && t("nav.apiChecking")}
            </span>
          </span>

          <nav aria-label={t("nav.primaryAria")} className="hidden md:block">
            <ul className="flex items-center gap-0.5 lg:gap-1">
              <li>
                <NavLink to="/" end className={navLinkClass}>
                  {t("nav.home")}
                </NavLink>
              </li>
              <li>
                <NavLink to="/search" className={navLinkClass}>
                  {t("nav.searchMedicines")}
                </NavLink>
              </li>
              <li>
                <NavLink to="/prescription" className={navLinkClass}>
                  {t("nav.prescriptionOcr")}
                </NavLink>
              </li>
              <li>
                <NavLink to="/savings" className={navLinkClass}>
                  {t("nav.savingsDashboard")}
                </NavLink>
              </li>
              <li>
                <NavLink to="/admin" className={navLinkClass}>
                  {t("nav.admin")}
                </NavLink>
              </li>
            </ul>
          </nav>

          <div className="relative inline-flex items-center">
            <label htmlFor={langSelectId} className="sr-only">
              {t("nav.languageLabel")}
            </label>
            <Globe
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500"
              aria-hidden="true"
            />
            <select
              id={langSelectId}
              value={locale}
              onChange={(e) => {
                if (isSupportedLocale(e.target.value)) {
                  setLocale(e.target.value);
                }
              }}
              className="min-h-[40px] cursor-pointer rounded-lg border border-slate-200 bg-white pl-7 pr-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-slate-300"
            >
              {SUPPORTED_LOCALES.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 md:hidden"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileOpen ? t("nav.closeMenu") : t("nav.openMenu")}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          id="mobile-nav-panel"
          aria-label={t("nav.mobileAria")}
          className="border-t border-slate-200 bg-white px-4 py-3 md:hidden"
        >
          <ul className="flex flex-col gap-1">
            <li>
              <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
                {t("nav.home")}
              </NavLink>
            </li>
            <li>
              <NavLink to="/search" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                {t("nav.searchMedicines")}
              </NavLink>
            </li>
            <li>
              <NavLink to="/prescription" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                {t("nav.prescriptionOcr")}
              </NavLink>
            </li>
            <li>
              <NavLink to="/savings" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                {t("nav.savingsDashboard")}
              </NavLink>
            </li>
            <li>
              <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                {t("nav.admin")}
              </NavLink>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
