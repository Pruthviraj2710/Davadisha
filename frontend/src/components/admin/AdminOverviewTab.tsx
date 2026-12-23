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
    <div className="space-y-6">
      {/* Compact Catalog Totals Overview */}
      <section
        aria-labelledby="admin-catalog-kpis"
        className="rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
      >
        <h2 id="admin-catalog-kpis" className="mb-4 text-base font-semibold text-[#172F27]">
          {t("adminOverview.kpiAria")}
        </h2>

        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#145C46]">
              <Pill className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("adminOverview.totalMedicines")}</span>
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#172F27] sm:text-3xl">
              {formatLocalizedNumber(overview.total_medicines, intlLocale)}
            </dd>
            <p className="mt-1 text-xs text-[#485D55]">
              {t("adminOverview.brandedGenericCounts", {
                branded: formatLocalizedNumber(overview.branded_count, intlLocale),
                generic: formatLocalizedNumber(overview.generic_count, intlLocale),
              })}
            </p>
          </div>

          <div className="rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#485D55]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("adminOverview.janAushadhi")}</span>
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#145C46] sm:text-3xl">
              {formatLocalizedNumber(overview.jan_aushadhi_count, intlLocale)}
            </dd>
            <p className="mt-1 text-xs text-[#485D55]">
              {t("adminOverview.discontinuedFlagged", {
                count: formatLocalizedNumber(overview.discontinued_count, intlLocale),
              })}
            </p>
          </div>

          <div className="rounded-lg border border-[#D5E0DA] bg-white p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#485D55]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("adminOverview.manufacturers")}</span>
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#172F27] sm:text-3xl">
              {formatLocalizedNumber(overview.total_manufacturers, intlLocale)}
            </dd>
            <p className="mt-1 text-xs text-[#485D55]">{t("adminOverview.manufacturersSub")}</p>
          </div>

          <div className="rounded-lg border border-[#D5E0DA] bg-white p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#485D55]">
              <Database className="h-3.5 w-3.5 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("adminOverview.activeIngredients")}</span>
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#172F27] sm:text-3xl">
              {formatLocalizedNumber(overview.total_ingredients, intlLocale)}
            </dd>
            <p className="mt-1 text-xs text-[#485D55]">{t("adminOverview.ingredientsSub")}</p>
          </div>
        </dl>
      </section>

      {/* Data Quality & Verification Review Queues */}
      <section aria-labelledby="admin-quality-heading" className="space-y-4">
        <div>
          <h2 id="admin-quality-heading" className="text-lg font-bold text-[#172F27] sm:text-xl">
            {t("adminOverview.qualityHeading")}
          </h2>
          <p className="mt-1 text-sm text-[#485D55]">{t("adminOverview.qualitySubheading")}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] p-4 sm:p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#8A4B12]">
                <FileWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("adminOverview.missingCompTitle")}</span>
              </p>
              <p className="text-2xl font-bold tabular-nums text-[#172F27]">
                {formatLocalizedNumber(overview.missing_composition_count, intlLocale)}
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_composition", "catalog")}
              >
                {t("adminOverview.reviewQueue")}
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] p-4 sm:p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#8A4B12]">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("adminOverview.unverifiedPricesTitle")}</span>
              </p>
              <p className="text-2xl font-bold tabular-nums text-[#172F27]">
                {formatLocalizedNumber(
                  overview.unverified_prices_count + overview.pending_review_prices_count,
                  intlLocale
                )}
              </p>
              <p className="text-xs text-[#485D55]">
                {t("adminOverview.verifiedPendingCounts", {
                  verified: formatLocalizedNumber(overview.verified_prices_count, intlLocale),
                  pending: formatLocalizedNumber(overview.pending_review_prices_count, intlLocale),
                })}
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("unverified_price", "pricing")}
              >
                {t("adminOverview.verifyPrices")}
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#172F27]">
                <PackageX className="h-4 w-4 shrink-0 text-[#485D55]" aria-hidden="true" />
                <span>{t("adminOverview.missingPackTitle")}</span>
              </p>
              <p className="text-2xl font-bold tabular-nums text-[#172F27]">
                {formatLocalizedNumber(overview.missing_pack_info_count, intlLocale)}
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_pack", "catalog")}
              >
                {t("adminOverview.reviewPackInfo")}
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#D5E0DA] bg-white p-4 sm:p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#172F27]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#485D55]" aria-hidden="true" />
                <span>{t("adminOverview.missingPriceTitle")}</span>
              </p>
              <p className="text-2xl font-bold tabular-nums text-[#172F27]">
                {formatLocalizedNumber(overview.missing_price_count, intlLocale)}
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectQualityQueue("missing_price", "pricing")}
              >
                {t("adminOverview.inspectMissingPrices")}
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Import History & Admin Audit Trail */}
      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        <section className="min-w-0 space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-semibold text-[#172F27]">{t("adminOverview.recentImportsTitle")}</h2>
            <p className="mt-1 text-xs text-[#485D55] sm:text-sm">{t("adminOverview.recentImportsDesc")}</p>
          </div>

          {overview.recent_import_batches.length === 0 ? (
            <p className="text-sm text-[#485D55]">{t("adminOverview.noImports")}</p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={batchesCaptionId}
              className="overflow-x-auto rounded-lg border border-[#D5E0DA]"
            >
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
                        <div className="font-semibold text-[#172F27]">{b.source_name}</div>
                        <div className="text-[#485D55]">{b.file_name}</div>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-[#172F27]">
                        {formatLocalizedNumber(b.records_inserted, intlLocale)} /{" "}
                        {formatLocalizedNumber(b.records_total, intlLocale)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-[#485D55]">
                        {formatLocalizedDate(b.imported_at, intlLocale, t("common.dateUnavailable"))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        <section className="min-w-0 space-y-4 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-semibold text-[#172F27]">{t("adminOverview.auditTrailTitle")}</h2>
            <p className="mt-1 text-xs text-[#485D55] sm:text-sm">{t("adminOverview.auditTrailDesc")}</p>
          </div>

          {overview.recent_audit_logs.length === 0 ? (
            <p className="text-sm text-[#485D55]">{t("adminOverview.noAuditLogs")}</p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={auditCaptionId}
              className="overflow-x-auto rounded-lg border border-[#D5E0DA]"
            >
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
                      <TableCell className="text-xs text-[#172F27]">
                        {log.entity_type} #{log.entity_id}
                      </TableCell>
                      <TableCell className="text-xs text-[#485D55]">
                        <div className="break-all text-[#172F27]">
                          {log.user_email || t("adminOverview.systemActor")}
                        </div>
                        <div className="text-[11px] text-[#485D55]">
                          {formatLocalizedDate(log.created_at, intlLocale, t("common.dateUnavailable"))}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
