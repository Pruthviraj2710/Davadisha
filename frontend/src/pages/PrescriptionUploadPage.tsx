import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  FileUp,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { CategoryBadge } from "@/components/medicine/CategoryBadge";
import { EmptyStateCard, ErrorStateCard } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import { getLocalizedApiErrorMessage } from "@/i18n/helpers";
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
  const { t } = useLanguage();
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      <div className="space-y-8">
        <div className="space-y-2">
          <h1 id="main-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t("ocrPage.heading")}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            {t("ocrPage.subheading")}
          </p>
        </div>

        {/* Upload Dropzone Card */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileUp className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              <span>{t("ocrPage.step1Title")}</span>
            </CardTitle>
            <CardDescription>
              {t("ocrPage.step1Desc")}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
              className={
                dragActive
                  ? "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-emerald-600 bg-emerald-50/70 px-6 py-10 text-center transition-colors"
                  : "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center transition-colors"
              }
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
                <UploadCloud className="h-6 w-6" aria-hidden="true" />
              </span>

              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  {t("ocrPage.dropzoneTitle")}
                </p>
                <p className="text-xs text-slate-600">
                  {t("ocrPage.dropzoneHint")}
                </p>
              </div>

              <input
                id={fileInputId}
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.pdf,image/*,application/pdf"
                onChange={onFileInputChange}
                className="sr-only"
              />

              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  <span>{selectedFile ? t("ocrPage.uploadAnotherFile") : t("ocrPage.chooseFile")}</span>
                </Button>
                {(selectedFile || ocrMeta) && (
                  <Button type="button" variant="outline" disabled={uploading} onClick={handleReset}>
                    {t("ocrPage.clear")}
                  </Button>
                )}
              </div>
            </div>

            {selectedFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
                <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                  <FileText className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>{selectedFile.name}</span>
                </span>
                <span className="tabular-nums text-slate-500">{formatFileSize(selectedFile.size)}</span>
              </div>
            )}

            {uploading && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4" role="status">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-950">
                  <span>
                    {uploadProgress < 100
                      ? t("ocrPage.uploadingProgress")
                      : t("ocrPage.matchingProgress")}
                  </span>
                  <span className="tabular-nums">{uploadProgress}%</span>
                </div>
                <progress
                  value={uploadProgress}
                  max={100}
                  aria-label={t("ocrPage.progressAria")}
                  className="h-2.5 w-full overflow-hidden rounded-full accent-emerald-700"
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
          </CardContent>
        </Card>

        {/* OCR Output & Editable Verification */}
        {ocrMeta && !uploading && (
          <div className="space-y-6">
            {ocrMeta.warnings.length > 0 && (
              <Alert variant="warning" role="status">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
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
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{t("ocrPage.extractedTitle")}</CardTitle>
                    <CardDescription>
                      {t("ocrPage.extractedDesc")}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={handleAddManualCandidate}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>{t("ocrPage.addMedicine")}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={rematching || candidates.length === 0}
                      onClick={() => void handleRematchEditedNames()}
                    >
                      <RefreshCw className={`h-4 w-4 ${rematching ? "animate-spin" : ""}`} aria-hidden="true" />
                      <span>{rematching ? t("ocrPage.rematching") : t("ocrPage.rematchAll")}</span>
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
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
                        <div
                          key={cand.candidate_id}
                          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {cand.confidence_status === "high_confidence" && (
                                <Badge variant="emerald">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{t("ocrPage.confidenceHigh")}</span>
                                </Badge>
                              )}
                              {cand.confidence_status === "needs_review" && (
                                <Badge variant="amber">
                                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{t("ocrPage.confidenceReview")}</span>
                                </Badge>
                              )}
                              {cand.confidence_status === "unmatched" && (
                                <Badge variant="red">
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{t("ocrPage.confidenceUnmatched")}</span>
                                </Badge>
                              )}
                              {cand.ocr_confidence !== null && (
                                <span className="text-xs text-slate-500 tabular-nums">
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
                              <Trash2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            </Button>
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor={editInputId} className="block text-xs font-medium text-slate-700">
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
                                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                              >
                                <Search className="h-4 w-4" aria-hidden="true" />
                                <span>{t("ocrPage.searchCatalog")}</span>
                              </Link>
                            </div>
                          </div>

                          {cand.review_reason && (
                            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
                              {cand.review_reason}
                            </p>
                          )}

                          {cand.matched_medicines.length > 0 && (
                            <div className="space-y-2 border-t border-slate-100 pt-3">
                              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                                {t("ocrPage.matchingRecordsHeading")}
                              </p>
                              <ul className="space-y-2">
                                {cand.matched_medicines.map((med) => {
                                  const rawComp = formatCompositionLine(med.ingredients, med.composition_summary);
                                  const composition =
                                    rawComp === "Composition unavailable" ? t("common.compositionUnavailable") : rawComp;
                                  return (
                                    <li
                                      key={med.id}
                                      className="flex flex-col justify-between gap-3 rounded-lg bg-slate-50 p-3 sm:flex-row sm:items-center"
                                    >
                                      <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-sm font-semibold text-slate-900">
                                            {med.brand_name}
                                          </span>
                                          <CategoryBadge category={med.category} />
                                        </div>
                                        <p className="text-xs text-slate-600">
                                          {med.manufacturer_name || t("common.manufacturerUnavailable")} &middot;{" "}
                                          {composition} &middot;{" "}
                                          {med.dosage_form || t("common.formUnavailable")}
                                        </p>
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        <Link
                                          to={`/medicines/${med.id}`}
                                          className="inline-flex min-h-[36px] items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                                        >
                                          {t("ocrPage.detailsBtn")}
                                        </Link>
                                        <Link
                                          to={`/medicines/${med.id}/compare`}
                                          className="inline-flex min-h-[36px] items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                                        >
                                          <span>{t("ocrPage.compareBtn")}</span>
                                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                        </Link>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Unmatched Names Summary */}
            {unmatchedNames.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base text-slate-900">{t("ocrPage.unmatchedTitle")}</CardTitle>
                  <CardDescription>
                    {t("ocrPage.unmatchedDesc")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2 text-sm">
                    {unmatchedNames.map((entry, idx) => (
                      <li
                        key={`${entry.extracted_name}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/50 px-3.5 py-2.5"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">{entry.extracted_name}</span>
                          <p className="text-xs text-slate-600">{entry.reason}</p>
                        </div>
                        <Link
                          to={`/search?q=${encodeURIComponent(entry.extracted_name)}`}
                          className="text-xs font-semibold text-emerald-800 hover:underline"
                        >
                          {t("ocrPage.searchUnmatched", { term: entry.extracted_name })}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {/* Raw OCR Text */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("ocrPage.rawOcrTitle")}</CardTitle>
                <CardDescription>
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
                </CardDescription>
              </CardHeader>
              <CardContent>
                {ocrMeta.extracted_text ? (
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
                    {ocrMeta.extracted_text}
                  </pre>
                ) : (
                  <p className="text-sm text-slate-600">{t("ocrPage.noRawText")}</p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
