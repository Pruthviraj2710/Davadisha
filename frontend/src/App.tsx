import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { AuthProvider } from "@/auth/AuthContext";
import { RouteErrorBoundary, RouteLoadingFallback } from "@/components/layout/RouteBoundary";
import { RouteSeoManager } from "@/lib/seo";
import { HomePage } from "@/pages/HomePage";
import { SearchResultsPage } from "@/pages/SearchResultsPage";

const MedicineDetailsPage = lazy(() =>
  import("@/pages/MedicineDetailsPage").then((m) => ({ default: m.MedicineDetailsPage }))
);
const ComparisonPage = lazy(() =>
  import("@/pages/ComparisonPage").then((m) => ({ default: m.ComparisonPage }))
);
const PrescriptionUploadPage = lazy(() =>
  import("@/pages/PrescriptionUploadPage").then((m) => ({ default: m.PrescriptionUploadPage }))
);
const SavingsDashboardPage = lazy(() =>
  import("@/pages/SavingsDashboardPage").then((m) => ({ default: m.SavingsDashboardPage }))
);
const PharmaciesPage = lazy(() =>
  import("@/pages/PharmaciesPage").then((m) => ({ default: m.PharmaciesPage }))
);
const SchemesPage = lazy(() =>
  import("@/pages/SchemesPage").then((m) => ({ default: m.SchemesPage }))
);
const LoginPage = lazy(() =>
  import("@/pages/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const AdminDashboardPage = lazy(() =>
  import("@/pages/AdminDashboardPage").then((m) => ({ default: m.AdminDashboardPage }))
);

function AppRoutes() {
  const location = useLocation();

  return (
    <RouteErrorBoundary routeKey={`${location.pathname}${location.search}`}>
      <RouteSeoManager />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchResultsPage />} />
          <Route path="/prescription" element={<PrescriptionUploadPage />} />
          <Route path="/medicines/:id" element={<MedicineDetailsPage />} />
          <Route path="/medicines/:id/compare" element={<ComparisonPage />} />
          <Route path="/savings" element={<SavingsDashboardPage />} />
          <Route path="/pharmacies" element={<PharmaciesPage />} />
          <Route path="/schemes" element={<SchemesPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/admin" element={<AdminDashboardPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
