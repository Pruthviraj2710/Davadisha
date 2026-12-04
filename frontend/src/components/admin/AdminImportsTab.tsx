import { CheckCircle2, FileSpreadsheet, ShieldAlert, UploadCloud } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { ConfirmActionDialog } from "@/components/admin/AdminDialogs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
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
      setFormError("Select a UTF-8 CSV file before importing.");
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith(".csv")) {
      setFormError("Only .csv files are accepted.");
      return;
    }
    if (!sourceName.trim() || sourceName.trim().length < 2) {
      setFormError("Source name is required for dataset provenance.");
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
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : "CSV import failed.");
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
            <span>Import CSV Medicine Dataset</span>
          </CardTitle>
          <CardDescription>
            Validate schema columns, prevent duplicate records via deterministic fingerprints, and track every batch in
            PostgreSQL.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <Alert variant="info">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              <div>
                <AlertTitle>Manual Verification Policy</AlertTitle>
                <AlertDescription>
                  Imported dataset prices are always saved as <strong>pending_review</strong> (`verified = false`). Admins
                  must inspect and verify prices explicitly before marking them verified.
                </AlertDescription>
              </div>
            </div>
          </Alert>

          {formError && (
            <Alert variant="error" role="alert">
              <AlertTitle>Import Rejected</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          {importResult && (
            <Alert variant="success" role="status">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <div className="space-y-1 text-xs">
                  <AlertTitle className="text-sm">
                    Import Batch #{importResult.batch.id} Completed ({importResult.batch.file_name})
                  </AlertTitle>
                  <AlertDescription>
                    Total rows: <strong>{importResult.batch.records_total}</strong> &middot; Inserted:{" "}
                    <strong>{importResult.batch.records_inserted}</strong> &middot; Duplicates skipped:{" "}
                    <strong>{importResult.duplicate_count}</strong> &middot; Invalid rows:{" "}
                    <strong>{importResult.invalid_row_count}</strong> &middot; Price status:{" "}
                    <strong>{importResult.prices_verification_status}</strong>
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
                Dataset CSV Format
              </label>
              <select
                id={formatId}
                value={datasetFormat}
                onChange={(e) => setDatasetFormat(e.target.value as ImportDatasetFormat)}
                className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="indian_medicine_catalog">
                  Indian Medicine Catalog (name, price(₹)/mrp, pack_size_label, short_composition1/2)
                </option>
                <option value="jan_aushadhi_pmbi">
                  PMBI Jan Aushadhi Rate Card (ja_code, name, composition, form, pack_qty, mrp_inr)
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={sourceNameId} className="block text-xs font-medium text-slate-700">
                Source Name <span aria-hidden="true">*</span>
              </label>
              <Input
                id={sourceNameId}
                required
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="e.g., PMBI State Rate Circular Dec 2026"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={sourceUrlId} className="block text-xs font-medium text-slate-700">
                Source URL (optional)
              </label>
              <Input
                id={sourceUrlId}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={licenceId} className="block text-xs font-medium text-slate-700">
                Licence / Attribution (optional)
              </label>
              <Input
                id={licenceId}
                value={licence}
                onChange={(e) => setLicence(e.target.value)}
                placeholder="e.g., Public Government Rate Card"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={fileId} className="block text-xs font-medium text-slate-700">
                CSV File (max 10 MB) <span aria-hidden="true">*</span>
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
                Validate &amp; Import Dataset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dataset Import Batch History</CardTitle>
          <CardDescription>Complete import batch history stored in PostgreSQL.</CardDescription>
        </CardHeader>
        <CardContent>
          {batches.length === 0 ? (
            <p className="text-sm text-slate-500">No dataset import batches recorded yet.</p>
          ) : (
            <div tabIndex={0} role="region" aria-labelledby={batchesCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
              <Table>
                <caption id={batchesCaptionId} className="sr-only">
                  Import batch audit history
                </caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Batch ID</TableHead>
                    <TableHead>Source &amp; File</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Inserted</TableHead>
                    <TableHead>Skipped</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Imported At</TableHead>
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
                      <TableCell className="text-xs tabular-nums">{b.records_total.toLocaleString("en-IN")}</TableCell>
                      <TableCell className="text-xs font-semibold tabular-nums text-emerald-800">
                        {b.records_inserted.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">{b.records_skipped.toLocaleString("en-IN")}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="emerald">{b.status}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        {formatDate(b.imported_at)}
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
        title="Confirm CSV Dataset Import"
        description={`Import "${selectedFile?.name ?? "selected file"}" under source "${sourceName.trim()}"? Duplicate fingerprints will be skipped and all newly imported prices will remain unverified (pending_review).`}
        confirmLabel="Run Import"
        busy={submitting}
        onConfirm={handleConfirmImport}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
