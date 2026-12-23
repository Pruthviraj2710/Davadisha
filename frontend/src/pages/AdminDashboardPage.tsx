import {
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Pill,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { AdminCatalogTab } from "@/components/admin/AdminCatalogTab";
import { MedicineFormDialog, PriceUpdateDialog } from "@/components/admin/AdminDialogs";
import { AdminImportsTab } from "@/components/admin/AdminImportsTab";
import { AdminOverviewTab } from "@/components/admin/AdminOverviewTab";
import { PageLayout } from "@/components/layout/PageLayout";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { formatLocalizedNumber, getLocalizedVerificationLabel } from "@/i18n/helpers";
import {
  type AdminMedicinesParams,
  ApiError,
  createAdminMedicine,
  fetchAdminImportHistory,
  fetchAdminMedicines,
  fetchAdminOverview,
  updateAdminMedicine,
  updateAdminMedicinePrice,
  uploadAdminDatasetImport,
} from "@/lib/api";
import type {
  AdminDataImportBatch,
  AdminMedicineCreatePayload,
  AdminMedicineListResponse,
  AdminMedicineRow,
  AdminMedicineUpdatePayload,
  AdminOverviewResponse,
  AdminPriceUpdatePayload,
  AdminQualityFilter,
  ImportDatasetFormat,
} from "@/types/medicine";

type AdminTab = "overview" | "catalog" | "pricing" | "imports";

export function AdminDashboardPage() {
  const { intlLocale, t } = useLanguage();
  const { token, user: currentUser, authLoading: authChecking, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const mobileDrawerId = useId();
  const mobileDrawerTitleId = useId();
  const mobileDrawerRef = useRef<HTMLDialogElement>(null);

  const [authError, setAuthError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<unknown>(null);

  const [medicineParams, setMedicineParams] = useState<AdminMedicinesParams>({ page: 1, limit: 20 });
  const [medicinesData, setMedicinesData] = useState<AdminMedicineListResponse | null>(null);
  const [medicinesLoading, setMedicinesLoading] = useState(false);
  const [medicinesError, setMedicinesError] = useState<unknown>(null);
  const loadedMedicinesKeyRef = useRef<string | null>(null);

  const [importBatches, setImportBatches] = useState<AdminDataImportBatch[]>([]);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const [medDialogState, setMedDialogState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    medicine: AdminMedicineRow | null;
  }>({ open: false, mode: "create", medicine: null });
  const [priceDialogMedicine, setPriceDialogMedicine] = useState<AdminMedicineRow | null>(null);
  const [dialogSubmitting, setDialogSubmitting] = useState(false);

  useEffect(() => {
    const drawer = mobileDrawerRef.current;
    if (!drawer) return;
    if (mobileNavOpen && !drawer.open) {
      drawer.showModal();
    } else if (!mobileNavOpen && drawer.open) {
      drawer.close();
    }
  }, [mobileNavOpen]);

  const clearSession = useCallback(
    (message?: string) => {
      loadedMedicinesKeyRef.current = null;
      setOverview(null);
      setMedicinesData(null);
      setImportBatches([]);
      setMobileNavOpen(false);
      if (message) setAuthError(message);
      logout();
    },
    [logout]
  );

  useEffect(() => {
    document.title = t("adminPage.pageTitle");
  }, [t]);

  const loadOverviewAndImports = useCallback(
    (activeToken: string, signal?: AbortSignal) => {
      setOverviewLoading(true);
      setOverviewError(null);
      Promise.all([
        fetchAdminOverview(activeToken, signal),
        fetchAdminImportHistory(activeToken, signal),
      ])
        .then(([ov, imp]) => {
          setOverview(ov);
          setImportBatches(imp.batches ?? []);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            clearSession(err.message);
            return;
          }
          setOverviewError(err);
        })
        .finally(() => setOverviewLoading(false));
    },
    [clearSession]
  );

  const loadMedicines = useCallback(
    (activeToken: string, params: AdminMedicinesParams, signal?: AbortSignal) => {
      const cacheKey = JSON.stringify(params);
      setMedicinesLoading(true);
      setMedicinesError(null);
      fetchAdminMedicines(activeToken, params, signal)
        .then((res) => {
          loadedMedicinesKeyRef.current = cacheKey;
          setMedicinesData(res);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          loadedMedicinesKeyRef.current = null;
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            clearSession(err.message);
            return;
          }
          setMedicinesError(err);
        })
        .finally(() => setMedicinesLoading(false));
    },
    [clearSession]
  );

  useEffect(() => {
    if (!token || !currentUser || currentUser.role !== "admin") return;
    const controller = new AbortController();
    loadOverviewAndImports(token, controller.signal);
    return () => controller.abort();
  }, [token, currentUser, loadOverviewAndImports]);

  useEffect(() => {
    if (!token || !currentUser || !isAdmin) return;
    if (activeTab !== "catalog" && activeTab !== "pricing") return;
    const cacheKey = JSON.stringify(medicineParams);
    if (loadedMedicinesKeyRef.current === cacheKey) return;
    const controller = new AbortController();
    loadMedicines(token, medicineParams, controller.signal);
    return () => controller.abort();
  }, [token, currentUser, isAdmin, activeTab, medicineParams, loadMedicines]);

  const refreshAllAdminViews = () => {
    if (!token) return;
    loadedMedicinesKeyRef.current = null;
    loadOverviewAndImports(token);
    if (activeTab === "catalog" || activeTab === "pricing") {
      loadMedicines(token, medicineParams);
    }
  };

  const handleCreateMedicine = async (payload: AdminMedicineCreatePayload) => {
    if (!token) return;
    setDialogSubmitting(true);
    try {
      const created = await createAdminMedicine(token, payload);
      setMedDialogState({ open: false, mode: "create", medicine: null });
      setActionBanner(t("adminPage.bannerCreated", { brand: created.brand_name, id: created.id }));
      refreshAllAdminViews();
    } finally {
      setDialogSubmitting(false);
    }
  };

  const handleEditMedicine = async (medicineId: number, payload: AdminMedicineUpdatePayload) => {
    if (!token) return;
    setDialogSubmitting(true);
    try {
      const updated = await updateAdminMedicine(token, medicineId, payload);
      setMedDialogState({ open: false, mode: "edit", medicine: null });
      setActionBanner(t("adminPage.bannerUpdated", { brand: updated.brand_name, id: updated.id }));
      refreshAllAdminViews();
    } finally {
      setDialogSubmitting(false);
    }
  };

  const handleUpdatePrice = async (medicineId: number, payload: AdminPriceUpdatePayload) => {
    if (!token) return;
    setDialogSubmitting(true);
    try {
      const updated = await updateAdminMedicinePrice(token, medicineId, payload);
      setPriceDialogMedicine(null);
      const statusLabel = updated.current_price?.verification_status
        ? getLocalizedVerificationLabel(
            updated.current_price.verification_status,
            t,
            updated.current_price.verification_status
          )
        : t("common.unavailable");
      setActionBanner(t("adminPage.bannerPriceUpdated", { brand: updated.brand_name, status: statusLabel }));
      refreshAllAdminViews();
    } finally {
      setDialogSubmitting(false);
    }
  };

  const handleUploadImport = async (params: {
    file: File;
    datasetFormat: ImportDatasetFormat;
    sourceName: string;
    sourceUrl?: string;
    licence?: string;
  }) => {
    if (!token) throw new Error(t("adminPage.sessionMissing"));
    const res = await uploadAdminDatasetImport(token, params);
    refreshAllAdminViews();
    return res;
  };

  const jumpToQualityQueue = (filter: AdminQualityFilter, targetTab: "catalog" | "pricing" = "catalog") => {
    setMedicineParams({
      q: "",
      category: "all",
      qualityFilter: filter,
      verificationStatus: targetTab === "pricing" && filter === "unverified_price" ? "unverified" : "",
      page: 1,
      limit: 20,
    });
    setActiveTab(targetTab);
  };

  const switchTab = (nextTab: AdminTab) => {
    setActiveTab(nextTab);
    setMobileNavOpen(false);
    if (nextTab === "pricing" && (!medicineParams.qualityFilter || medicineParams.qualityFilter === "all")) {
      setMedicineParams((prev) => ({
        ...prev,
        qualityFilter: "unverified_price",
        page: 1,
      }));
    } else if (nextTab === "catalog" && medicineParams.qualityFilter === "unverified_price") {
      setMedicineParams((prev) => ({
        ...prev,
        qualityFilter: "all",
        page: 1,
      }));
    }
  };

  const pendingPricingCount = overview
    ? overview.unverified_prices_count + overview.pending_review_prices_count
    : null;

  const navItems = [
    { key: "overview" as const, label: t("adminPage.tabOverview"), icon: LayoutDashboard, count: null },
    { key: "catalog" as const, label: t("adminPage.tabCatalog"), icon: Pill, count: null },
    { key: "pricing" as const, label: t("adminPage.tabPricing"), icon: ShieldCheck, count: pendingPricingCount },
    { key: "imports" as const, label: t("adminPage.tabImports"), icon: FileSpreadsheet, count: null },
  ];

  const activeNavItem = navItems.find((item) => item.key === activeTab) ?? navItems[0];

  return (
    <PageLayout>
      {authChecking ? (
        <div className="space-y-4">
          <h1 id="main-heading" tabIndex={-1} className="sr-only">
            {t("adminPage.verifyingSession")}
          </h1>
          <LoadingCardGrid count={2} />
        </div>
      ) : !currentUser || !token || !isAdmin ? (
        <section className="mx-auto max-w-lg rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-8">
          <div className="space-y-4">
            <div className="inline-flex w-fit items-center gap-1.5 rounded-md border border-[#E3C8AE] bg-[#FBF4EC] px-3 py-1 text-xs font-semibold text-[#8A4B12]">
              <Lock className="h-3.5 w-3.5 text-[#8A4B12]" aria-hidden="true" />
              <span>{t("adminPage.restrictedAccess")}</span>
            </div>
            <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-[#172F27]">
              {t("adminPage.loginTitle")}
            </h1>
            <p className="text-sm leading-relaxed text-[#485D55]">
              {currentUser && !isAdmin ? t("adminPage.roleRequired") : t("adminPage.signInRedirectDesc")}
            </p>

            {authError && (
              <Alert variant="error" role="alert">
                <AlertTitle>{t("adminPage.authRequiredTitle")}</AlertTitle>
                <AlertDescription>{authError}</AlertDescription>
              </Alert>
            )}

            {currentUser && !isAdmin ? (
              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
                <Link
                  to="/"
                  className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg bg-[#145C46] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F4635]"
                >
                  {t("loginPage.backHome")}
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    logout();
                    navigate("/login", { state: { from: "/admin" } });
                  }}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{t("nav.signOut")}</span>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
                <Link
                  to="/login"
                  state={{ from: "/admin" }}
                  className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg bg-[#145C46] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0F4635]"
                >
                  {t("adminPage.goToLogin")}
                </Link>
                <Link
                  to="/"
                  className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg border border-[#6E857D] bg-white px-4 py-2 text-sm font-semibold text-[#172F27] hover:bg-[#EAF2ED]"
                >
                  {t("loginPage.backHome")}
                </Link>
              </div>
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Workspace Header */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D5E0DA] pb-5">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald">
                  <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {t("adminPage.adminBadge")}
                </Badge>
                <span className="break-all text-xs text-[#485D55]">{currentUser.email}</span>
              </div>
              <h1
                id="main-heading"
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
              >
                {t("adminPage.heading")}
              </h1>
              <p className="max-w-3xl text-sm leading-relaxed text-[#485D55]">{t("adminPage.subheading")}</p>
            </div>

            <div className="hidden lg:block">
              <Button type="button" variant="outline" onClick={() => clearSession()}>
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("adminPage.signOut")}</span>
              </Button>
            </div>
          </header>

          {/* Mobile & Narrow Tablet Navigation Trigger Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D5E0DA] bg-white p-3 lg:hidden">
            <Button
              type="button"
              variant="secondary"
              aria-expanded={mobileNavOpen}
              aria-controls={mobileDrawerId}
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("adminPage.sectionsTrigger")}</span>
            </Button>

            <span className="min-w-0 truncate text-sm font-semibold text-[#172F27]">
              {activeNavItem.label}
            </span>

            <Button type="button" variant="outline" size="sm" onClick={() => clearSession()}>
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t("adminPage.signOut")}</span>
            </Button>
          </div>

          {/* Mobile Responsive Modal Drawer (< 1024px) */}
          <dialog
            ref={mobileDrawerRef}
            id={mobileDrawerId}
            aria-labelledby={mobileDrawerTitleId}
            onClose={() => setMobileNavOpen(false)}
            onClick={(e) => {
              if (e.target === mobileDrawerRef.current) {
                setMobileNavOpen(false);
              }
            }}
            className="m-0 h-full max-h-none w-[min(86vw,20rem)] border-r border-[#D5E0DA] bg-white p-0 text-[#172F27] shadow-2xl backdrop:bg-[#172F27]/45 lg:hidden"
          >
            <div className="flex h-full flex-col justify-between p-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#D5E0DA] pb-3">
                  <div>
                    <p id={mobileDrawerTitleId} className="text-sm font-bold text-[#172F27]">
                      {t("adminPage.sidebarTitle")}
                    </p>
                    <p className="truncate text-xs text-[#485D55]">{currentUser.email}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    autoFocus
                    aria-label={t("adminPage.closeDrawerAria")}
                    onClick={() => setMobileNavOpen(false)}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>

                <nav aria-label={t("adminPage.mobileNavAria")} className="space-y-1.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isCurrent = activeTab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-current={isCurrent ? "page" : undefined}
                        onClick={() => switchTab(item.key)}
                        className={
                          isCurrent
                            ? "flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-3.5 py-2.5 text-left text-sm font-semibold text-[#145C46]"
                            : "flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium text-[#172F27] hover:bg-[#F6F8F5]"
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count !== null && item.count > 0 && (
                          <span className="rounded-full bg-[#FBF4EC] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#8A4B12] ring-1 ring-inset ring-[#E3C8AE]">
                            {formatLocalizedNumber(item.count, intlLocale)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="border-t border-[#D5E0DA] pt-3">
                <Button type="button" variant="outline" className="w-full" onClick={() => clearSession()}>
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("adminPage.signOut")}</span>
                </Button>
              </div>
            </div>
          </dialog>

          {/* Main Admin Workspace: Desktop Internal Sidebar + Content */}
          <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
            <div className="hidden rounded-lg border border-[#D5E0DA] bg-white p-3 lg:sticky lg:top-24 lg:block">
              <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-[#485D55]">
                {t("adminPage.sidebarTitle")}
              </p>
              <nav aria-label={t("adminPage.tabsAria")} className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isCurrent = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-current={isCurrent ? "page" : undefined}
                      onClick={() => switchTab(item.key)}
                      className={
                        isCurrent
                          ? "flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-3 py-2 text-left text-sm font-semibold text-[#145C46] transition-colors"
                          : "flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border border-transparent px-3 py-2 text-left text-sm font-medium text-[#172F27] transition-colors hover:bg-[#F6F8F5]"
                      }
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="leading-snug">{item.label}</span>
                      </span>
                      {item.count !== null && item.count > 0 && (
                        <span className="shrink-0 rounded-full bg-[#FBF4EC] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#8A4B12] ring-1 ring-inset ring-[#E3C8AE]">
                          {formatLocalizedNumber(item.count, intlLocale)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="min-w-0 space-y-6">
              {actionBanner && (
                <Alert variant="success" role="status">
                  <AlertTitle>{t("adminPage.actionRecorded")}</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{actionBanner}</span>
                    <button
                      type="button"
                      onClick={() => setActionBanner(null)}
                      className="min-h-[36px] text-xs font-semibold underline"
                    >
                      {t("adminPage.dismiss")}
                    </button>
                  </AlertDescription>
                </Alert>
              )}

              {activeTab === "overview" && (
                <>
                  {overviewLoading && <LoadingCardGrid count={4} />}
                  {!overviewLoading && Boolean(overviewError) && (
                    <ErrorStateCard
                      title={t("adminPage.overviewErrorTitle")}
                      error={overviewError}
                      onRetry={() => loadOverviewAndImports(token)}
                    />
                  )}
                  {!overviewLoading && !overviewError && overview && (
                    <AdminOverviewTab overview={overview} onSelectQualityQueue={jumpToQualityQueue} />
                  )}
                </>
              )}

              {(activeTab === "catalog" || activeTab === "pricing") && (
                <AdminCatalogTab
                  mode={activeTab}
                  data={medicinesData}
                  loading={medicinesLoading}
                  error={medicinesError}
                  params={medicineParams}
                  onChangeParams={setMedicineParams}
                  onRetry={() => loadMedicines(token, medicineParams)}
                  onOpenCreate={() => setMedDialogState({ open: true, mode: "create", medicine: null })}
                  onOpenEdit={(med) => setMedDialogState({ open: true, mode: "edit", medicine: med })}
                  onOpenPriceUpdate={(med) => setPriceDialogMedicine(med)}
                />
              )}

              {activeTab === "imports" && (
                <AdminImportsTab batches={importBatches} onUploadImport={handleUploadImport} />
              )}
            </div>
          </div>

          {/* Modal Dialogs */}
          <MedicineFormDialog
            open={medDialogState.open}
            mode={medDialogState.mode}
            initialMedicine={medDialogState.medicine}
            submitting={dialogSubmitting}
            onClose={() => setMedDialogState({ open: false, mode: "create", medicine: null })}
            onSubmitCreate={handleCreateMedicine}
            onSubmitEdit={handleEditMedicine}
          />

          <PriceUpdateDialog
            open={Boolean(priceDialogMedicine)}
            medicine={priceDialogMedicine}
            submitting={dialogSubmitting}
            onClose={() => setPriceDialogMedicine(null)}
            onSubmitPrice={handleUpdatePrice}
          />
        </div>
      )}
    </PageLayout>
  );
}
