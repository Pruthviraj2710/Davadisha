import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import { formatLocalizedNumber, getLocalizedApiErrorMessage } from "@/i18n/helpers";
import { rematchPrescriptionNames, uploadPrescriptionFile } from "@/lib/api";
import { formatCompositionLine } from "@/lib/format";
import type {
  ExtractedMedicineCandidate,
  PrescriptionUploadResponse,
  UnmatchedMedicineEntry,
} from "@/types/medicine";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".pdf"];

function isAllowedFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  const extMatch = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const mimeMatch =
    file.type.startsWith("image/") || file.type === "application/pdf" || file.type === "";
  return extMatch && mimeMatch;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PrescriptionUploadPage() {
  const { intlLocale, t } = useLanguage();
  const location = useLocation();
  const fileInputId = useId();
  const cameraInputId = useId();
  const uploadHeadingId = useId();
  const extractedHeadingId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const consumedInitialFileRef = useRef<File | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [rematching, setRematching] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<unknown>(null);

  const [ocrMeta, setOcrMeta] = useState<Pick<
    PrescriptionUploadResponse,
    "filename" | "content_type" | "file_size_bytes" | "page_count" | "extracted_text" | "warnings"
  > | null>(null);
  const [candidates, setCandidates] = useState<ExtractedMedicineCandidate[]>([]);
  const [unmatchedNames, setUnmatchedNames] = useState<UnmatchedMedicineEntry[]>([]);
  const [editedNames, setEditedNames] = useState<Record<string, string>>({});

  useEffect(() => {
    document.title = t("ocrPage.pageTitle");
  }, [t]);

  const applyMatchPayload = (
    nextCandidates: ExtractedMedicineCandidate[],
    nextUnmatched: UnmatchedMedicineEntry[],
    warnings: string[]
  ) => {
    setCandidates(nextCandidates);
    setUnmatchedNames(nextUnmatched);
    const initialEdits: Record<string, string> = {};
    for (const c of nextCandidates) {
      initialEdits[c.candidate_id] = c.extracted_name;
    }
    setEditedNames(initialEdits);
    setOcrMeta((prev) => (prev ? { ...prev, warnings } : prev));
  };

  const handleFileSelection = async (file: File | null) => {
    if (!file) return;
    setValidationError(null);
    setApiError(null);

    if (!isAllowedFile(file)) {
      setValidationError(t("ocrPage.invalidFileType"));
      return;
    }
    if (file.size === 0) {
      setValidationError(t("ocrPage.emptyFile"));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setValidationError(t("ocrPage.fileTooLarge"));
      return;
    }

    setSelectedFile(file);
    setUploadProgress(0);
    setUploading(true);
    setOcrMeta(null);
    setCandidates([]);
    setUnmatchedNames([]);
    setEditedNames({});

    try {
      const response = await uploadPrescriptionFile(file, (percent) => {
        setUploadProgress(percent);
      });
      setUploadProgress(100);
      setOcrMeta({
        filename: response.filename,
        content_type: response.content_type,
        file_size_bytes: response.file_size_bytes,
        page_count: response.page_count,
        extracted_text: response.extracted_text,
        warnings: response.warnings,
      });
      applyMatchPayload(response.extracted_candidates, response.unmatched_names, response.warnings);
    } catch (err) {
      setApiError(err);
    } finally {
      setUploading(false);
    }
  };

  useEffect(() => {
    const state = location.state as { initialFile?: File } | null;
    if (state?.initialFile && state.initialFile !== consumedInitialFileRef.current) {
      consumedInitialFileRef.current = state.initialFile;
      void handleFileSelection(state.initialFile);
    }
  }, [location.state]);

  const onFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    void handleFileSelection(file);
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    void handleFileSelection(file);
  };

  const handleRematchEditedNames = async () => {
    const namesToMatch = candidates
      .map((c) => (editedNames[c.candidate_id] ?? c.extracted_name).trim())
      .filter((name) => name.length > 0);

    if (namesToMatch.length === 0) {
      setValidationError(t("ocrPage.emptyRematchError"));
      return;
    }
    setValidationError(null);
    setApiError(null);
    setRematching(true);

    try {
      const result = await rematchPrescriptionNames(namesToMatch);
      applyMatchPayload(result.extracted_candidates, result.unmatched_names, result.warnings);
    } catch (err) {
      setApiError(err);
    } finally {
      setRematching(false);
    }
  };

  const handleAddManualCandidate = () => {
    const newId = `manual-add-${Date.now()}`;
    const newCandidate: ExtractedMedicineCandidate = {
      candidate_id: newId,
      raw_line: t("ocrPage.manualRawLine"),
      extracted_name: "",
      ocr_confidence: null,
      extraction_reason: t("ocrPage.manualReason"),
      confidence_status: "unmatched",
      needs_review: true,
      review_reason: t("ocrPage.manualReviewReason"),
      matched_medicines: [],
    };
    setCandidates((prev) => [...prev, newCandidate]);
    setEditedNames((prev) => ({ ...prev, [newId]: "" }));
  };

  const handleRemoveCandidate = (candidateId: string) => {
    setCandidates((prev) => prev.filter((c) => c.candidate_id !== candidateId));
    setEditedNames((prev) => {
      const copy = { ...prev };
      delete copy[candidateId];
      return copy;
    });
  };

  const handleReset = () => {
    setSelectedFile(null);
    setUploadProgress(0);
    setUploading(false);
    setValidationError(null);
    setApiError(null);
    setOcrMeta(null);
    setCandidates([]);
    setUnmatchedNames([]);
    setEditedNames({});
  };

  return (
    <PageLayout>
      <div className="space-y-6 sm:space-y-8">
        <header className="max-w-3xl space-y-2">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
          >
            {t("ocrPage.heading")}
          </h1>
          <p className="text-sm leading-relaxed text-[#485D55] sm:text-base">{t("ocrPage.subheading")}</p>
        </header>

        {/* Privacy Practices & OCR Limitation Banner */}
        <div className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3.5 text-xs text-[#8A4B12] sm:text-sm">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t("ocrPage.privacyNoticeTitle")}</p>
              <p className="leading-relaxed">{t("ocrPage.privacyNoticeBody")}</p>
            </div>
          </div>
        </div>

        {/* File Upload Workspace */}
        <section
          aria-labelledby={uploadHeadingId}
          className="space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
        >
          <div className="space-y-1">
            <h2 id={uploadHeadingId} className="text-lg font-semibold text-[#172F27]">
              {t("ocrPage.step1Title")}
            </h2>
            <p className="text-sm text-[#485D55]">{t("ocrPage.step1Desc")}</p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            className={
              dragActive
                ? "flex flex-col items-center justify-center gap-3.5 rounded-lg border-2 border-dashed border-[#145C46] bg-[#EAF2ED] px-5 py-8 text-center transition-colors sm:py-10"
                : "flex flex-col items-center justify-center gap-3.5 rounded-lg border-2 border-dashed border-[#C6D8CE] bg-[#F6F8F5] px-5 py-8 text-center transition-colors sm:py-10"
            }
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#C6D8CE] bg-white text-[#145C46]">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </span>

            <div className="max-w-lg space-y-1">
              <p className="text-sm font-semibold text-[#172F27] sm:text-base">{t("ocrPage.dropzoneTitle")}</p>
              <p className="text-xs leading-relaxed text-[#485D55]">{t("ocrPage.dropzoneHint")}</p>
              <p className="pt-1 text-xs font-medium text-[#145C46]">{t("ocrPage.supportedFormatsBadge")}</p>
            </div>

            <input
              id={fileInputId}
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.pdf,image/png,image/jpeg,image/webp,image/tiff,image/bmp,application/pdf"
              onChange={onFileInputChange}
              className="sr-only"
            />
            <input
              id={cameraInputId}
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              capture="environment"
              onChange={onFileInputChange}
              className="sr-only"
            />

            <div className="flex w-full max-w-md flex-col justify-center gap-2 pt-1 sm:w-auto sm:max-w-none sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto"
              >
                <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{selectedFile ? t("ocrPage.uploadAnotherFile") : t("ocrPage.chooseFile")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={uploading}
                onClick={() => cameraInputRef.current?.click()}
                className="w-full sm:w-auto"
              >
                <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("ocrPage.takePhoto")}</span>
              </Button>
              {(selectedFile || ocrMeta) && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={uploading}
                  onClick={handleReset}
                  className="w-full sm:w-auto"
                >
                  {t("ocrPage.clear")}
                </Button>
              )}
            </div>
          </div>

          {selectedFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] px-4 py-2.5 text-xs text-[#485D55]">
              <span className="inline-flex min-w-0 items-center gap-2 font-medium text-[#172F27]">
                <FileText className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                <span className="truncate">{selectedFile.name}</span>
              </span>
              <span className="tabular-nums text-[#485D55]">{formatFileSize(selectedFile.size)}</span>
            </div>
          )}

          {uploading && (
            <div className="space-y-2.5 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] p-4" role="status">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#172F27]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#145C46]" aria-hidden="true" />
                  <span>
                    {uploadProgress < 100 ? t("ocrPage.uploadingProgress") : t("ocrPage.matchingProgress")}
                  </span>
                </span>
                <span className="tabular-nums">{uploadProgress}%</span>
              </div>
              <progress
                value={uploadProgress < 100 ? uploadProgress : undefined}
                max={100}
                aria-label={t("ocrPage.progressAria")}
                className="block h-2 w-full accent-[#145C46]"
              />
            </div>
          )}

          {validationError && (
            <Alert variant="error" role="alert">
              <AlertTitle>{t("ocrPage.invalidInputTitle")}</AlertTitle>
              <AlertDescription>{validationError}</AlertDescription>
            </Alert>
          )}

          {Boolean(apiError) && (
            <ErrorStateCard
              title={t("ocrPage.uploadFailedTitle")}
              error={apiError ? getLocalizedApiErrorMessage(apiError, t) : apiError}
              onRetry={selectedFile ? () => void handleFileSelection(selectedFile) : undefined}
            />
          )}
        </section>

        {/* OCR Output & Editable Verification */}
        {ocrMeta && !uploading && (
          <div className="space-y-6">
            {/* Completion Status Notice */}
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-4 py-3 text-xs text-[#172F27] sm:text-sm"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t("ocrPage.completionTitle")}</p>
                  <p className="text-xs text-[#485D55]">
                    {t("ocrPage.completionSummary", {
                      filename: ocrMeta.filename,
                      count: formatLocalizedNumber(candidates.length, intlLocale),
                    })}
                  </p>
                </div>
              </div>
            </div>

            {ocrMeta.warnings.length > 0 && (
              <Alert variant="warning" role="status">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
                  <div>
                    <AlertTitle>{t("ocrPage.warningsTitle")}</AlertTitle>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                      {ocrMeta.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Alert>
            )}

            {/* Editable Extracted Medicines */}
            <section
              aria-labelledby={extractedHeadingId}
              className="space-y-5 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D5E0DA]/80 pb-4">
                <div className="max-w-2xl">
                  <h2 id={extractedHeadingId} className="text-lg font-semibold text-[#172F27] sm:text-xl">
                    {t("ocrPage.extractedTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#485D55]">{t("ocrPage.extractedDesc")}</p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
                  <Button type="button" variant="outline" size="default" onClick={handleAddManualCandidate}>
                    <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("ocrPage.addMedicine")}</span>
                  </Button>
                  <Button
                    type="button"
                    size="default"
                    disabled={rematching || candidates.length === 0}
                    onClick={() => void handleRematchEditedNames()}
                  >
                    <RefreshCw
                      className={`h-4 w-4 shrink-0 ${rematching ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{rematching ? t("ocrPage.rematching") : t("ocrPage.rematchAll")}</span>
                  </Button>
                </div>
              </div>

              {candidates.length === 0 ? (
                <EmptyStateCard
                  title={t("ocrPage.noCandidatesTitle")}
                  description={t("ocrPage.noCandidatesDesc")}
                  actionLabel={t("ocrPage.addMedicineManually")}
                  onAction={handleAddManualCandidate}
                />
              ) : (
                <div className="space-y-4">
                  {candidates.map((cand) => {
                    const currentText = editedNames[cand.candidate_id] ?? cand.extracted_name;
                    const editInputId = `edit-${cand.candidate_id}`;

                    return (
                      <article
                        key={cand.candidate_id}
                        className="space-y-3 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5]/50 p-4 sm:p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {cand.confidence_status === "high_confidence" && (
                              <Badge variant="emerald">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t("ocrPage.confidenceHigh")}</span>
                              </Badge>
                            )}
                            {cand.confidence_status === "needs_review" && (
                              <Badge variant="amber">
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t("ocrPage.confidenceReview")}</span>
                              </Badge>
                            )}
                            {cand.confidence_status === "unmatched" && (
                              <Badge variant="red">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{t("ocrPage.confidenceUnmatched")}</span>
                              </Badge>
                            )}
                            {cand.ocr_confidence !== null && (
                              <span className="text-xs font-medium text-[#485D55] tabular-nums">
                                {t("ocrPage.ocrConfidence", { pct: cand.ocr_confidence.toFixed(1) })}
                              </span>
                            )}
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("ocrPage.removeAria", {
                              name: currentText || t("ocrPage.medicineRowFallback"),
                            })}
                            onClick={() => handleRemoveCandidate(cand.candidate_id)}
                          >
                            <Trash2 className="h-4 w-4 text-[#485D55]" aria-hidden="true" />
                          </Button>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor={editInputId} className="block break-words text-xs font-medium text-[#485D55]">
                            {t("ocrPage.editableLabel", { line: cand.raw_line })}
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                              id={editInputId}
                              value={currentText}
                              onChange={(e) =>
                                setEditedNames((prev) => ({ ...prev, [cand.candidate_id]: e.target.value }))
                              }
                              placeholder={t("ocrPage.editablePlaceholder")}
                              autoCorrect="off"
                              spellCheck={false}
                            />
                            <Link
                              to={
                                currentText.trim()
                                  ? `/search?q=${encodeURIComponent(currentText.trim())}`
                                  : "/search"
                              }
                              className="inline-flex min-h-[48px] shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-4 py-2 text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                            >
                              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>{t("ocrPage.searchCatalog")}</span>
                            </Link>
                          </div>
                        </div>

                        {cand.review_reason && (
                          <p className="rounded-md border border-[#E3C8AE] bg-[#FBF4EC] px-3 py-2 text-xs leading-relaxed text-[#8A4B12]">
                            <strong className="font-semibold">{t("ocrPage.reviewHintTitle")} </strong>
                            <span>{cand.review_reason}</span>
                          </p>
                        )}

                        {cand.matched_medicines.length > 0 && (
                          <div className="space-y-2.5 border-t border-[#D5E0DA] pt-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-[#485D55]">
                              {t("ocrPage.matchingRecordsHeading")}
                            </p>
                            <ul className="list-none space-y-2 p-0">
                              {cand.matched_medicines.map((med) => {
                                const rawComp = formatCompositionLine(med.ingredients, med.composition_summary);
                                const composition =
                                  rawComp === "Composition unavailable" ? t("common.compositionUnavailable") : rawComp;
                                return (
                                  <li
                                    key={med.id}
                                    className="flex flex-col justify-between gap-3 rounded-lg border border-[#D5E0DA] bg-white p-3.5 sm:flex-row sm:items-center"
                                  >
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="break-words text-sm font-semibold text-[#172F27]">
                                          {med.brand_name}
                                        </span>
                                        <CategoryBadge category={med.category} />
                                      </div>
                                      <p className="break-words text-xs text-[#485D55]">
                                        {med.manufacturer_name || t("common.manufacturerUnavailable")} &middot;{" "}
                                        {composition} &middot;{" "}
                                        {med.dosage_form || t("common.formUnavailable")}
                                        {med.strength ? ` (${med.strength})` : ""}
                                      </p>
                                    </div>
                                    <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row">
                                      <Link
                                        to={`/medicines/${med.id}`}
                                        className="inline-flex min-h-[44px] touch-manipulation items-center justify-center rounded-lg border border-[#6E857D] bg-white px-3.5 py-2 text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                                      >
                                        {t("ocrPage.detailsBtn")}
                                        <span className="sr-only"> — {med.brand_name}</span>
                                      </Link>
                                      <Link
                                        to={`/medicines/${med.id}/compare`}
                                        className="inline-flex min-h-[44px] touch-manipulation items-center justify-center gap-1 rounded-lg bg-[#145C46] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F4635]"
                                      >
                                        <span>{t("ocrPage.compareBtn")}</span>
                                        <span className="sr-only"> — {med.brand_name}</span>
                                        <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      </Link>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Unmatched Names Summary */}
            {unmatchedNames.length > 0 && (
              <section className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
                <div>
                  <h2 className="text-base font-semibold text-[#172F27]">{t("ocrPage.unmatchedTitle")}</h2>
                  <p className="mt-1 text-sm text-[#485D55]">{t("ocrPage.unmatchedDesc")}</p>
                </div>
                <ul className="list-none space-y-2 p-0 text-sm">
                  {unmatchedNames.map((entry, idx) => (
                    <li
                      key={`${entry.extracted_name}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/60 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <span className="break-words font-semibold text-[#172F27]">{entry.extracted_name}</span>
                        <p className="text-xs text-[#485D55]">{entry.reason}</p>
                      </div>
                      <Link
                        to={`/search?q=${encodeURIComponent(entry.extracted_name)}`}
                        className="inline-flex min-h-[40px] items-center text-xs font-semibold text-[#145C46] hover:underline"
                      >
                        {t("ocrPage.searchUnmatched", { term: entry.extracted_name })}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Raw OCR Text */}
            <section className="space-y-3 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
              <div>
                <h2 className="text-base font-semibold text-[#172F27]">{t("ocrPage.rawOcrTitle")}</h2>
                <p className="mt-0.5 text-xs text-[#485D55]">
                  {ocrMeta.page_count > 1
                    ? t("ocrPage.rawOcrMetaPlural", {
                        filename: ocrMeta.filename,
                        pages: ocrMeta.page_count,
                        size: formatFileSize(ocrMeta.file_size_bytes),
                      })
                    : t("ocrPage.rawOcrMetaSingle", {
                        filename: ocrMeta.filename,
                        pages: ocrMeta.page_count,
                        size: formatFileSize(ocrMeta.file_size_bytes),
                      })}
                </p>
              </div>
              {ocrMeta.extracted_text ? (
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4 font-mono text-xs leading-relaxed text-[#172F27]">
                  {ocrMeta.extracted_text}
                </pre>
              ) : (
                <p className="text-sm text-[#485D55]">{t("ocrPage.noRawText")}</p>
              )}
            </section>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
