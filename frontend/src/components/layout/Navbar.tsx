import { Activity, Menu, Pill, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";

import { fetchHealth } from "@/lib/api";
import { cn } from "@/lib/utils";

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiState, setApiState] = useState<"checking" | "connected" | "offline">("checking");

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((res) => {
        setApiState(res.status === "ok" && res.database === "connected" ? "connected" : "offline");
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setApiState("offline");
      });
    return () => controller.abort();
  }, []);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "inline-flex min-h-[44px] items-center rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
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
        Skip to main content
      </a>

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Pill className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-lg font-bold leading-none tracking-tight text-slate-900">DavaDisha</span>
            <span className="text-[11px] font-medium text-emerald-800">Affordable Medicine Discovery</span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex",
              apiState === "connected" && "border-emerald-200 bg-emerald-50 text-emerald-900",
              apiState === "offline" && "border-amber-200 bg-amber-50 text-amber-900",
              apiState === "checking" && "border-slate-200 bg-slate-50 text-slate-700"
            )}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {apiState === "connected" && "PostgreSQL API Connected"}
              {apiState === "offline" && "Backend API Unavailable"}
              {apiState === "checking" && "Checking API..."}
            </span>
          </span>

          <nav aria-label="Primary" className="hidden md:block">
            <ul className="flex items-center gap-1">
              <li>
                <NavLink to="/" end className={navLinkClass}>
                  Home
                </NavLink>
              </li>
              <li>
                <NavLink to="/search" className={navLinkClass}>
                  Search Medicines
                </NavLink>
              </li>
              <li>
                <NavLink to="/prescription" className={navLinkClass}>
                  Prescription OCR
                </NavLink>
              </li>
              <li>
                <NavLink to="/savings" className={navLinkClass}>
                  Savings Dashboard
                </NavLink>
              </li>
              <li>
                <NavLink to="/admin" className={navLinkClass}>
                  Admin
                </NavLink>
              </li>
            </ul>
          </nav>

          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 md:hidden"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          id="mobile-nav-panel"
          aria-label="Mobile Primary"
          className="border-t border-slate-200 bg-white px-4 py-3 md:hidden"
        >
          <ul className="flex flex-col gap-1">
            <li>
              <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Home
              </NavLink>
            </li>
            <li>
              <NavLink to="/search" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Search Medicines
              </NavLink>
            </li>
            <li>
              <NavLink to="/prescription" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Prescription OCR
              </NavLink>
            </li>
            <li>
              <NavLink to="/savings" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Savings Dashboard
              </NavLink>
            </li>
            <li>
              <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Admin
              </NavLink>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
