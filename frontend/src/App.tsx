import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AdminDashboardPage } from "@/pages/AdminDashboardPage";
import { ComparisonPage } from "@/pages/ComparisonPage";
import { HomePage } from "@/pages/HomePage";
import { MedicineDetailsPage } from "@/pages/MedicineDetailsPage";
import { PrescriptionUploadPage } from "@/pages/PrescriptionUploadPage";
import { SavingsDashboardPage } from "@/pages/SavingsDashboardPage";
import { SearchResultsPage } from "@/pages/SearchResultsPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/search" element={<SearchResultsPage />} />
        <Route path="/prescription" element={<PrescriptionUploadPage />} />
        <Route path="/medicines/:id" element={<MedicineDetailsPage />} />
        <Route path="/medicines/:id/compare" element={<ComparisonPage />} />
        <Route path="/savings" element={<SavingsDashboardPage />} />
        <Route path="/admin" element={<AdminDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
