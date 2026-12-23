import { ChevronDown, Globe, LogOut, Menu, ShieldCheck, User as UserIcon, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { BrandMark } from "@/components/layout/BrandMark";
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
  const { user, authLoading, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const langSelectId = useId();
  const accountMenuId = useId();
  const accountWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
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

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (accountWrapRef.current && !accountWrapRef.current.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        setMobileOpen((prev) => {
          if (prev) {
            window.requestAnimationFrame(() => mobileMenuButtonRef.current?.focus());
          }
          return false;
        });
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    setAccountOpen(false);
    setMobileOpen(false);
  }, [location.pathname]);

  const handleSignOut = () => {
    setAccountOpen(false);
    setMobileOpen(false);
    logout();
    if (location.pathname.startsWith("/admin")) {
      navigate("/", { replace: true });
    }
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "inline-flex h-[48px] items-center whitespace-nowrap border-b-2 px-2 text-sm font-semibold transition-colors xl:px-2.5",
      isActive
        ? "border-[#145C46] text-[#145C46]"
        : "border-transparent text-[#485D55] hover:border-[#D5E0DA] hover:text-[#172F27]"
    );

  // Concise navigation items; mobile drawer activates below 1024px (lg) so desktop links never overflow.
  const navItems = useMemo(
    () =>
      [
        { to: "/", label: t("nav.home"), end: true },
        { to: "/search", label: t("nav.searchMedicines"), end: false },
        { to: "/prescription", label: t("nav.prescriptionOcr"), end: false },
        { to: "/savings", label: t("nav.savingsDashboard"), end: false },
        { to: "/pharmacies", label: t("nav.pharmacies"), end: false },
        { to: "/schemes", label: t("nav.schemes"), end: false },
      ] as const,
    [t]
  );

  return (
    <header className="sticky top-0 z-30 border-b border-[#D5E0DA] bg-white">
      <a
        href="#main-heading"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[#145C46] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t("nav.skipToMain")}
      </a>

      <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
        <Link to="/" className="inline-flex min-h-[48px] shrink-0 items-center rounded-md">
          <BrandMark compact />
        </Link>

        <nav aria-label={t("nav.primaryAria")} className="hidden lg:block">
          <ul className="flex items-center gap-1 xl:gap-2">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={navLinkClass}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="relative inline-flex shrink-0 items-center">
            <label htmlFor={langSelectId} className="sr-only">
              {t("nav.languageLabel")}
            </label>
            <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#485D55]" aria-hidden="true" />
            <select
              id={langSelectId}
              value={locale}
              onChange={(e) => {
                if (isSupportedLocale(e.target.value)) {
                  setLocale(e.target.value);
                }
              }}
              className="h-[44px] w-auto max-w-[94px] cursor-pointer rounded-md border border-[#6E857D] bg-white pl-7 pr-1.5 text-xs font-semibold text-[#172F27] hover:bg-[#EAF2ED]/50 sm:max-w-[110px] sm:pr-2"
            >
              {SUPPORTED_LOCALES.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop Auth Control: Sign In button or compact Account menu */}
          {!authLoading && !user && (
            <Link
              to="/login"
              state={{ from: location.pathname + location.search }}
              className="hidden h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-[#145C46] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4635] lg:inline-flex"
            >
              {t("nav.signIn")}
            </Link>
          )}

          {!authLoading && user && (
            <div ref={accountWrapRef} className="relative hidden shrink-0 lg:block">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-controls={accountOpen ? accountMenuId : undefined}
                aria-label={t("nav.accountMenu", { name: user.name })}
                onClick={() => setAccountOpen((prev) => !prev)}
                className="inline-flex h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#145C46] bg-[#EAF2ED] px-3 text-sm font-semibold text-[#145C46] transition-colors hover:bg-[#DCE9E1]"
              >
                <UserIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("nav.account")}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>

              {accountOpen && (
                <div
                  id={accountMenuId}
                  role="menu"
                  className="absolute right-0 top-full z-40 mt-2 w-64 rounded-lg border border-[#D5E0DA] bg-white p-2 shadow-lg"
                >
                  <div className="border-b border-[#D5E0DA] px-3 py-2.5">
                    <p className="text-[11px] font-medium text-[#485D55]">{t("nav.signedInAs")}</p>
                    <p className="truncate text-sm font-bold text-[#172F27]">{user.name}</p>
                    <p className="truncate text-xs text-[#485D55]">{user.email}</p>
                    <span
                      className={cn(
                        "mt-1.5 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold",
                        isAdmin ? "bg-[#FBF4EC] text-[#8A4B12]" : "bg-[#EAF2ED] text-[#145C46]"
                      )}
                    >
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      <span>{isAdmin ? t("nav.roleAdmin") : t("nav.roleUser")}</span>
                    </span>
                  </div>

                  <div className="mt-1 space-y-1">
                    {isAdmin && (
                      <Link
                        to="/admin"
                        role="menuitem"
                        onClick={() => setAccountOpen(false)}
                        className="flex min-h-[48px] w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-[#172F27] hover:bg-[#EAF2ED] hover:text-[#145C46]"
                      >
                        <ShieldCheck className="h-4 w-4 text-[#8A4B12]" aria-hidden="true" />
                        <span>{t("nav.adminDashboard")}</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="flex min-h-[48px] w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>{t("nav.signOut")}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            ref={mobileMenuButtonRef}
            type="button"
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-md border border-[#6E857D] bg-white text-[#172F27] hover:bg-[#EAF2ED] lg:hidden"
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
          className="border-t border-[#D5E0DA] bg-white px-4 py-4 lg:hidden"
        >
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-[48px] w-full items-center border-l-2 px-3.5 py-2.5 text-sm font-semibold transition-colors",
                      isActive
                        ? "border-[#145C46] bg-[#EAF2ED] text-[#145C46]"
                        : "border-transparent text-[#172F27] hover:bg-[#EAF2ED]/70"
                    )
                  }
                  onClick={() => setMobileOpen(false)}
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-2 border-t border-[#D5E0DA] pt-3">
            {!authLoading && !user && (
              <Link
                to="/login"
                state={{ from: location.pathname + location.search }}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[48px] w-full items-center justify-center rounded-md bg-[#145C46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4635]"
              >
                {t("nav.signIn")}
              </Link>
            )}

            {!authLoading && user && (
              <div className="space-y-2 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#172F27]">{user.name}</p>
                    <p className="truncate text-xs text-[#485D55]">{user.email}</p>
                  </div>
                  <span
                    className={cn(
                      "rounded px-2 py-0.5 text-[11px] font-semibold",
                      isAdmin ? "bg-[#FBF4EC] text-[#8A4B12]" : "bg-[#EAF2ED] text-[#145C46]"
                    )}
                  >
                    {isAdmin ? t("nav.roleAdmin") : t("nav.roleUser")}
                  </span>
                </div>

                {isAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[48px] w-full items-center gap-2 rounded-md border border-[#D5E0DA] bg-white px-3.5 py-2 text-sm font-semibold text-[#172F27] hover:bg-[#EAF2ED]"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#8A4B12]" aria-hidden="true" />
                    <span>{t("nav.adminDashboard")}</span>
                  </Link>
                )}

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{t("nav.signOut")}</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1 text-xs font-medium text-[#485D55]">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  apiState === "connected" && "bg-[#145C46]",
                  apiState === "offline" && "bg-[#8A4B12]",
                  apiState === "checking" && "bg-[#6E857D]"
                )}
                aria-hidden="true"
              />
              <span>
                {apiState === "connected" && t("nav.apiConnected")}
                {apiState === "offline" && t("nav.apiOffline")}
                {apiState === "checking" && t("nav.apiChecking")}
              </span>
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
