import { Eye, EyeOff, Lock, LogOut, ShieldCheck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { AdminCatalogTab } from "@/components/admin/AdminCatalogTab";
import { MedicineFormDialog, PriceUpdateDialog } from "@/components/admin/AdminDialogs";
import { AdminImportsTab } from "@/components/admin/AdminImportsTab";
import { AdminOverviewTab } from "@/components/admin/AdminOverviewTab";
import { ErrorStateCard, LoadingCardGrid } from "@/components/medicine/StatusStates";
import { PageLayout } from "@/components/layout/PageLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import { getLocalizedApiErrorMessage, getLocalizedVerificationLabel } from "@/i18n/helpers";
import {
  type AdminMedicinesParams,
  ApiError,
  createAdminMedicine,
  fetchAdminImportHistory,
  fetchAdminMedicines,
  fetchAdminOverview,
  fetchCurrentAuthUser,
  loginAdmin,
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
  AuthUser,
  ImportDatasetFormat,
} from "@/types/medicine";

const ADMIN_TOKEN_STORAGE_KEY = "davadisha_admin_jwt";
type AdminTab = "overview" | "catalog" | "pricing" | "imports";

export function AdminDashboardPage() {
  const { t } = useLanguage();
  const emailId = useId();
  const passwordId = useId();

  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(Boolean(token));
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<unknown>(null);

  const [medicineParams, setMedicineParams] = useState<AdminMedicinesParams>({ page: 1, limit: 20 });
  const [medicinesData, setMedicinesData] = useState<AdminMedicineListResponse | null>(null);
  const [medicinesLoading, setMedicinesLoading] = useState(false);
  const [medicinesError, setMedicinesError] = useState<unknown>(null);

  const [importBatches, setImportBatches] = useState<AdminDataImportBatch[]>([]);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const [medDialogState, setMedDialogState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    medicine: AdminMedicineRow | null;
  }>({ open: false, mode: "create", medicine: null });
  const [priceDialogMedicine, setPriceDialogMedicine] = useState<AdminMedicineRow | null>(null);
  const [dialogSubmitting, setDialogSubmitting] = useState(false);

  const clearSession = useCallback((message?: string) => {
    try {
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    setToken(null);
    setCurrentUser(null);
    setOverview(null);
    setMedicinesData(null);
    setImportBatches([]);
    if (message) setAuthError(message);
  }, []);

  useEffect(() => {
    document.title = t("adminPage.pageTitle");
  }, [t]);

  // Validate stored token on mount or token change
  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      setCurrentUser(null);
      return;
    }
    const controller = new AbortController();
    setAuthChecking(true);
    fetchCurrentAuthUser(token, controller.signal)
      .then((user) => {
        if (user.role !== "admin") {
          clearSession(t("adminPage.roleRequired"));
          return;
        }
        setCurrentUser(user);
        setAuthError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        clearSession(t("adminPage.sessionExpired"));
      })
      .finally(() => setAuthChecking(false));
    return () => controller.abort();
  }, [token, clearSession, t]);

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
      setMedicinesLoading(true);
      setMedicinesError(null);
      fetchAdminMedicines(activeToken, params, signal)
        .then((res) => setMedicinesData(res))
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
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
    if (!token || !currentUser || currentUser.role !== "admin") return;
    if (activeTab !== "catalog" && activeTab !== "pricing") return;
    const controller = new AbortController();
    loadMedicines(token, medicineParams, controller.signal);
    return () => controller.abort();
  }, [token, currentUser, activeTab, medicineParams, loadMedicines]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError(null);
    setLoginLoading(true);
    try {
      const res = await loginAdmin(loginEmail.trim(), loginPassword);
      if (res.user.role !== "admin") {
        setAuthError(t("adminPage.roleDeniedError"));
        return;
      }
      try {
        window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, res.access_token);
      } catch {
        // Ignore storage error
      }
      setLoginPassword("");
      setToken(res.access_token);
      setCurrentUser(res.user);
    } catch (err) {
      setAuthError(getLocalizedApiErrorMessage(err, t, t("adminPage.signInFailed")));
    } finally {
      setLoginLoading(false);
    }
  };

  const refreshAllAdminViews = () => {
    if (!token) return;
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

  return (
    <PageLayout>
      {authChecking ? (
        <div className="space-y-4">
          <h1 id="main-heading" tabIndex={-1} className="sr-only">
            {t("adminPage.verifyingSession")}
          </h1>
          <LoadingCardGrid count={2} />
        </div>
      ) : !currentUser || !token ? (
        <div className="mx-auto max-w-md py-6">
          <Card>
            <CardHeader className="space-y-2">
              <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
                <Lock className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>{t("adminPage.restrictedAccess")}</span>
              </div>
              <CardTitle>
                <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold text-slate-900">
                  {t("adminPage.loginTitle")}
                </h1>
              </CardTitle>
              <CardDescription>
                {t("adminPage.loginSubtitle")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLogin} className="space-y-4">
                {authError && (
                  <Alert variant="error" role="alert">
                    <AlertTitle>{t("adminPage.authRequiredTitle")}</AlertTitle>
                    <AlertDescription>{authError}</AlertDescription>
                  </Alert>
                )}

                <div className="space-y-1.5">
                  <label htmlFor={emailId} className="block text-xs font-medium text-slate-700">
                    {t("adminPage.emailLabel")}
                  </label>
                  <Input
                    id={emailId}
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder={t("adminPage.emailPlaceholder")}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor={passwordId} className="block text-xs font-medium text-slate-700">
                    {t("adminPage.passwordLabel")}
                  </label>
                  <div className="relative flex items-center gap-2">
                    <Input
                      id={passwordId}
                      name="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? t("adminPage.hidePassword") : t("adminPage.showPassword")}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                <Button type="submit" disabled={loginLoading} className="min-h-[44px] w-full">
                  {loginLoading ? t("adminPage.signingIn") : t("adminPage.signIn")}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Admin Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald">
                  <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {t("adminPage.adminBadge")}
                </Badge>
                <span className="text-xs text-slate-600">{currentUser.email}</span>
              </div>
              <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {t("adminPage.heading")}
              </h1>
              <p className="text-sm text-slate-600">
                {t("adminPage.subheading")}
              </p>
            </div>

            <Button type="button" variant="outline" onClick={() => clearSession()}>
              <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {t("adminPage.signOut")}
            </Button>
          </div>

          {actionBanner && (
            <Alert variant="success" role="status">
              <AlertTitle>{t("adminPage.actionRecorded")}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{actionBanner}</span>
                <button
                  type="button"
                  onClick={() => setActionBanner(null)}
                  className="text-xs font-semibold underline"
                >
                  {t("adminPage.dismiss")}
                </button>
              </AlertDescription>
            </Alert>
          )}

          {/* Section Switcher */}
          <nav aria-label={t("adminPage.tabsAria")} className="flex flex-wrap gap-2">
            {(
              [
                ["overview", t("adminPage.tabOverview")],
                ["catalog", t("adminPage.tabCatalog")],
                ["pricing", t("adminPage.tabPricing")],
                ["imports", t("adminPage.tabImports")],
              ] as const
            ).map(([tabKey, label]) => {
              const isCurrent = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => switchTab(tabKey)}
                  className={
                    isCurrent
                      ? "min-h-[44px] rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm"
                      : "min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  }
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Active Tab Body */}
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
