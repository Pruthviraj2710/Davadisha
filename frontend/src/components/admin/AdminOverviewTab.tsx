import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  FileWarning,
  PackageX,
  Pill,
  ShieldAlert,
} from "lucide-react";
import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import type { AdminOverviewResponse, AdminQualityFilter } from "@/types/medicine";

export function AdminOverviewTab({
  overview,
  onSelectQualityQueue,
}: {
  overview: AdminOverviewResponse;
  onSelectQualityQueue: (filter: AdminQualityFilter, targetTab?: "catalog" | "pricing") => void;
}) {
  const batchesCaptionId = useId();
  const auditCaptionId = useId();

  return (
    <div className="space-y-8">
      {/* Catalog & Manufacturer KPIs */}
      <section aria-labelledby="admin-catalog-kpis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 id="admin-catalog-kpis" className="sr-only">
          Catalog totals
        </h2>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-900">
              <Pill className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Total Medicines</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {overview.total_medicines.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-slate-600">
              Branded: {overview.branded_count.toLocaleString("en-IN")} &middot; Generic:{" "}
              {overview.generic_count.toLocaleString("en-IN")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Jan Aushadhi (PMBI)</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-emerald-900">
              {overview.jan_aushadhi_count.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-slate-600">
              Discontinued flagged: {overview.discontinued_count.toLocaleString("en-IN")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Building2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Manufacturers</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {overview.total_manufacturers.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-slate-600">Normalized pharmaceutical entities</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Database className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Active Ingredients</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {overview.total_ingredients.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-slate-600">Normalized salt taxonomy records</p>
          </CardContent>
        </Card>
      </section>

      {/* Data Quality & Verification Statistics */}
      <section aria-labelledby="admin-quality-heading" className="space-y-4">
        <div>
          <h2 id="admin-quality-heading" className="text-xl font-bold text-slate-900">
            Data-Quality &amp; Verification Queues
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Inspect incomplete compositions, missing pack quantities, and unverified prices directly in PostgreSQL.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-amber-200 bg-amber-50/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-amber-950">
                <FileWarning className="h-4 w-4 text-amber-700" aria-hidden="true" />
                <span>Missing / Incomplete Composition</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {overview.missing_composition_count.toLocaleString("en-IN")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_composition", "catalog")}
              >
                Review Queue
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-slate-900">
                <PackageX className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Missing Pack Size / Unit</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {overview.missing_pack_info_count.toLocaleString("en-IN")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_pack", "catalog")}
              >
                Review Pack Info
              </Button>
            </CardContent>
          </Card>

          <Card className="border-amber-200 bg-amber-50/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-amber-950">
                <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                <span>Unverified / Pending Prices</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {(overview.unverified_prices_count + overview.pending_review_prices_count).toLocaleString("en-IN")}
              </p>
              <p className="text-xs text-slate-600">
                Verified: {overview.verified_prices_count.toLocaleString("en-IN")} &middot; Pending:{" "}
                {overview.pending_review_prices_count.toLocaleString("en-IN")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("unverified_price", "pricing")}
              >
                Verify Prices
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-slate-900">
                <AlertTriangle className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Missing Active Price</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {overview.missing_price_count.toLocaleString("en-IN")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_price", "pricing")}
              >
                Inspect Missing Prices
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Import History & Admin Audit Trail */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Dataset Imports</CardTitle>
            <CardDescription>Real dataset ingestion runs recorded in PostgreSQL (`data_import_batches`).</CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recent_import_batches.length === 0 ? (
              <p className="text-sm text-slate-500">No dataset import batches recorded yet.</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={batchesCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
                <Table>
                  <caption id={batchesCaptionId} className="sr-only">
                    Recent dataset import batches
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Source / File</TableHead>
                      <TableHead>Inserted</TableHead>
                      <TableHead>Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.recent_import_batches.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell className="text-xs">
                          <div className="font-semibold text-slate-900">{b.source_name}</div>
                          <div className="text-slate-500">{b.file_name}</div>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {b.records_inserted.toLocaleString("en-IN")} / {b.records_total.toLocaleString("en-IN")}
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

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Admin Audit Trail</CardTitle>
            <CardDescription>Immutable log of admin edits, price verifications, and imports.</CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recent_audit_logs.length === 0 ? (
              <p className="text-sm text-slate-500">No admin changes have been logged yet.</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={auditCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
                <Table>
                  <caption id={auditCaptionId} className="sr-only">
                    Recent administrative audit log entries
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Actor &amp; Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.recent_audit_logs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="text-xs">
                          <Badge variant="slate">{log.action}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-700">
                          {log.entity_type} #{log.entity_id}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          <div>{log.user_email || "System"}</div>
                          <div className="text-[11px] text-slate-500">{formatDate(log.created_at)}</div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
