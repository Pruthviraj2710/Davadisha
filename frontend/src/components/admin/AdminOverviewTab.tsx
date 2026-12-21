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
import { useLanguage } from "@/i18n";
import { formatLocalizedDate, formatLocalizedNumber } from "@/i18n/helpers";
import type { AdminOverviewResponse, AdminQualityFilter } from "@/types/medicine";

export function AdminOverviewTab({
  overview,
  onSelectQualityQueue,
}: {
  overview: AdminOverviewResponse;
  onSelectQualityQueue: (filter: AdminQualityFilter, targetTab?: "catalog" | "pricing") => void;
}) {
  const { intlLocale, t } = useLanguage();
  const batchesCaptionId = useId();
  const auditCaptionId = useId();

  return (
    <div className="space-y-8">
      {/* Catalog & Manufacturer KPIs */}
      <section aria-labelledby="admin-catalog-kpis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 id="admin-catalog-kpis" className="sr-only">
          {t("adminOverview.kpiAria")}
        </h2>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-900">
              <Pill className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("adminOverview.totalMedicines")}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {formatLocalizedNumber(overview.total_medicines, intlLocale)}
            </p>
            <p className="text-xs text-slate-600">
              {t("adminOverview.brandedGenericCounts", {
                branded: formatLocalizedNumber(overview.branded_count, intlLocale),
                generic: formatLocalizedNumber(overview.generic_count, intlLocale),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("adminOverview.janAushadhi")}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-emerald-900">
              {formatLocalizedNumber(overview.jan_aushadhi_count, intlLocale)}
            </p>
            <p className="text-xs text-slate-600">
              {t("adminOverview.discontinuedFlagged", {
                count: formatLocalizedNumber(overview.discontinued_count, intlLocale),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Building2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("adminOverview.manufacturers")}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {formatLocalizedNumber(overview.total_manufacturers, intlLocale)}
            </p>
            <p className="text-xs text-slate-600">{t("adminOverview.manufacturersSub")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Database className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{t("adminOverview.activeIngredients")}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {formatLocalizedNumber(overview.total_ingredients, intlLocale)}
            </p>
            <p className="text-xs text-slate-600">{t("adminOverview.ingredientsSub")}</p>
          </CardContent>
        </Card>
      </section>

      {/* Data Quality & Verification Statistics */}
      <section aria-labelledby="admin-quality-heading" className="space-y-4">
        <div>
          <h2 id="admin-quality-heading" className="text-xl font-bold text-slate-900">
            {t("adminOverview.qualityHeading")}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("adminOverview.qualitySubheading")}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-amber-200 bg-amber-50/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-amber-950">
                <FileWarning className="h-4 w-4 text-amber-700" aria-hidden="true" />
                <span>{t("adminOverview.missingCompTitle")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {formatLocalizedNumber(overview.missing_composition_count, intlLocale)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_composition", "catalog")}
              >
                {t("adminOverview.reviewQueue")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-slate-900">
                <PackageX className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>{t("adminOverview.missingPackTitle")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {formatLocalizedNumber(overview.missing_pack_info_count, intlLocale)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_pack", "catalog")}
              >
                {t("adminOverview.reviewPackInfo")}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-amber-200 bg-amber-50/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-amber-950">
                <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                <span>{t("adminOverview.unverifiedPricesTitle")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {formatLocalizedNumber(
                  overview.unverified_prices_count + overview.pending_review_prices_count,
                  intlLocale
                )}
              </p>
              <p className="text-xs text-slate-600">
                {t("adminOverview.verifiedPendingCounts", {
                  verified: formatLocalizedNumber(overview.verified_prices_count, intlLocale),
                  pending: formatLocalizedNumber(overview.pending_review_prices_count, intlLocale),
                })}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("unverified_price", "pricing")}
              >
                {t("adminOverview.verifyPrices")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-slate-900">
                <AlertTriangle className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>{t("adminOverview.missingPriceTitle")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {formatLocalizedNumber(overview.missing_price_count, intlLocale)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_price", "pricing")}
              >
                {t("adminOverview.inspectMissingPrices")}
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Import History & Admin Audit Trail */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("adminOverview.recentImportsTitle")}</CardTitle>
            <CardDescription>{t("adminOverview.recentImportsDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recent_import_batches.length === 0 ? (
              <p className="text-sm text-slate-500">{t("adminOverview.noImports")}</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={batchesCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
                <Table>
                  <caption id={batchesCaptionId} className="sr-only">
                    {t("adminOverview.batchesCaption")}
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("adminOverview.colSourceFile")}</TableHead>
                      <TableHead>{t("adminOverview.colInserted")}</TableHead>
                      <TableHead>{t("adminOverview.colDate")}</TableHead>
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
                          {formatLocalizedNumber(b.records_inserted, intlLocale)} /{" "}
                          {formatLocalizedNumber(b.records_total, intlLocale)}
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

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("adminOverview.auditTrailTitle")}</CardTitle>
            <CardDescription>{t("adminOverview.auditTrailDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recent_audit_logs.length === 0 ? (
              <p className="text-sm text-slate-500">{t("adminOverview.noAuditLogs")}</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={auditCaptionId} className="overflow-x-auto rounded-lg border border-slate-200">
                <Table>
                  <caption id={auditCaptionId} className="sr-only">
                    {t("adminOverview.auditCaption")}
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("adminOverview.colAction")}</TableHead>
                      <TableHead>{t("adminOverview.colTarget")}</TableHead>
                      <TableHead>{t("adminOverview.colActorDate")}</TableHead>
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
                          <div>{log.user_email || t("adminOverview.systemActor")}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatLocalizedDate(log.created_at, intlLocale, t("common.dateUnavailable"))}
                          </div>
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
