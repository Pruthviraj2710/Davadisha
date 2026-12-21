import { CheckCircle2, FileSpreadsheet, ShieldAlert, UploadCloud } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { ConfirmActionDialog } from "@/components/admin/AdminDialogs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLanguage } from "@/i18n";
import {
  formatLocalizedDate,
  formatLocalizedNumber,
  getLocalizedApiErrorMessage,
  getLocalizedVerificationLabel,
} from "@/i18n/helpers";
import type {
  AdminDataImportBatch,
  AdminDatasetImportResponse,
  ImportDatasetFormat,
} from "@/types/medicine";

export function AdminImportsTab({
  batches,
  onUploadImport,
}: {
  batches: AdminDataImportBatch[];
  onUploadImport: (params: {
    file: File;
    datasetFormat: ImportDatasetFormat;
    sourceName: string;
    sourceUrl?: string;
    licence?: string;
  }) => Promise<AdminDatasetImportResponse>;
}) {
  const { intlLocale, t } = useLanguage();
  const formatId = useId();
  const sourceNameId = useId();
  const sourceUrlId = useId();
  const licenceId = useId();
  const fileId = useId();
  const batchesCaptionId = useId();

  const [datasetFormat, setDatasetFormat] = useState<ImportDatasetFormat>("indian_medicine_catalog");
  const [sourceName, setSourceName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [licence, setLicence] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<AdminDatasetImportResponse | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!selectedFile) {
      setFormError(t("adminImports.errSelectCsv"));
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith(".csv")) {
      setFormError(t("adminImports.errOnlyCsv"));
      return;
    }
    if (!sourceName.trim() || sourceName.trim().length < 2) {
      setFormError(t("adminImports.errSourceRequired"));
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmImport = async () => {
    if (!selectedFile) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const result = await onUploadImport({
        file: selectedFile,
        datasetFormat,
        sourceName: sourceName.trim(),
        sourceUrl: sourceUrl.trim() || undefined,
        licence: licence.trim() || undefined,
      });
      setImportResult(result);
      setConfirmOpen(false);
    } catch (err) {
      setConfirmOpen(false);
      setFormError(getLocalizedApiErrorMessage(err, t, t("adminImports.errImportFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <span>{t("adminImports.title")}</span>
          </CardTitle>
          <CardDescription>
            {t("adminImports.desc")}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <Alert variant="info">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              <div>
                <AlertTitle>{t("adminImports.policyTitle")}</AlertTitle>
                <AlertDescription>
                  {t("adminImports.policyBody")}
                </AlertDescription>
              </div>
            </div>
          </Alert>

          {formError && (
            <Alert variant="error" role="alert">
              <AlertTitle>{t("adminImports.importRejectedTitle")}</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          {importResult && (
            <Alert variant="success" role="status">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <div className="space-y-1 text-xs">
                  <AlertTitle className="text-sm">
                    {t("adminImports.batchTitle", {
                      id: importResult.batch.id,
                      file: importResult.batch.file_name,
                    })}
                  </AlertTitle>
                  <AlertDescription>
                    {t("adminImports.batchSummary", {
                      total: formatLocalizedNumber(importResult.batch.records_total, intlLocale),
                      inserted: formatLocalizedNumber(importResult.batch.records_inserted, intlLocale),
                      duplicates: formatLocalizedNumber(importResult.duplicate_count, intlLocale),
                      invalid: formatLocalizedNumber(importResult.invalid_row_count, intlLocale),
                      status: getLocalizedVerificationLabel(
                        importResult.prices_verification_status,
                        t,
                        importResult.prices_verification_status
                      ),
                    })}
                  </AlertDescription>
                  {importResult.sample_errors.length > 0 && (
                    <ul className="list-disc pl-4 pt-1 text-slate-700">
                      {importResult.sample_errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={formatId} className="block text-xs font-medium text-slate-700">
                {t("adminImports.csvFormatLabel")}
              </label>
              <select
                id={formatId}
                value={datasetFormat}
                onChange={(e) => setDatasetFormat(e.target.value as ImportDatasetFormat)}
                className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="indian_medicine_catalog">
                  {t("adminImports.formatIndianCatalog")}
                </option>
                <option value="jan_aushadhi_pmbi">
                  {t("adminImports.formatJanAushadhi")}
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={sourceNameId} className="block text-xs font-medium text-slate-700">
                {t("adminImports.sourceNameLabel")} <span aria-hidden="true">*</span>
              </label>
              <Input
                id={sourceNameId}
                required
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder={t("adminImports.sourceNamePlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={sourceUrlId} className="block text-xs font-medium text-slate-700">
                {t("adminImports.sourceUrlLabel")}
              </label>
              <Input
                id={sourceUrlId}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={t("adminImports.sourceUrlPlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={licenceId} className="block text-xs font-medium text-slate-700">
                {t("adminImports.licenceLabel")}
              </label>
              <Input
                id={licenceId}
                value={licence}
                onChange={(e) => setLicence(e.target.value)}
                placeholder={t("adminImports.licencePlaceholder")}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={fileId} className="block text-xs font-medium text-slate-700">
                {t("adminImports.csvFileLabel")} <span aria-hidden="true">*</span>
              </label>
              <Input
                id={fileId}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="sm:col-span-2">
              <Button type="submit" disabled={submitting} className="min-h-[44px]">
                <UploadCloud className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("adminImports.submitButton")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("adminImports.historyTitle")}</CardTitle>
          <CardDescription>{t("adminImports.historyDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {batches.length === 0 ? (
            <p className="text-sm text-slate-500">{t("adminImports.noBatches")}</p>
          ) : (
            <div tabIndex={0} role="region" aria-labelledby={batchesCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
              <Table>
                <caption id={batchesCaptionId} className="sr-only">
                  {t("adminImports.batchesCaption")}
                </caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminImports.colBatchId")}</TableHead>
                    <TableHead>{t("adminImports.colSourceFile")}</TableHead>
                    <TableHead>{t("adminImports.colTotal")}</TableHead>
                    <TableHead>{t("adminImports.colInserted")}</TableHead>
                    <TableHead>{t("adminImports.colSkipped")}</TableHead>
                    <TableHead>{t("adminImports.colStatus")}</TableHead>
                    <TableHead>{t("adminImports.colImportedAt")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batches.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="text-xs font-medium tabular-nums">#{b.id}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-semibold text-slate-900">{b.source_name}</div>
                        <div className="text-slate-500">{b.file_name}</div>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {formatLocalizedNumber(b.records_total, intlLocale)}
                      </TableCell>
                      <TableCell className="text-xs font-semibold tabular-nums text-emerald-800">
                        {formatLocalizedNumber(b.records_inserted, intlLocale)}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {formatLocalizedNumber(b.records_skipped, intlLocale)}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="emerald">{b.status}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        {formatLocalizedDate(b.imported_at, intlLocale, t("common.dateUnavailable"))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmActionDialog
        open={confirmOpen}
        title={t("adminImports.confirmTitle")}
        description={t("adminImports.confirmDesc", {
          file: selectedFile?.name ?? t("adminImports.selectedFileFallback"),
          source: sourceName.trim(),
        })}
        confirmLabel={t("adminImports.confirmAction")}
        busy={submitting}
        onConfirm={handleConfirmImport}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
