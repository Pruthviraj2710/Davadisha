import { BarChart3, ChevronDown, ChevronUp, TrendingDown } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLanguage } from "@/i18n";
import { formatLocalizedCurrency, formatLocalizedNumber } from "@/i18n/helpers";
import { formatPercentage } from "@/lib/format";
import type { CostSummary, MonthlySavingsBucket } from "@/types/medicine";

function toNumeric(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function CostSummaryCard({
  summary,
  totalComparisons,
}: {
  summary: CostSummary;
  totalComparisons: number;
}) {
  const { intlLocale, t } = useLanguage();
  const originalCost = toNumeric(summary.original_total_cost);
  const alternativeCost = toNumeric(summary.alternative_total_cost);
  const netSavings = toNumeric(summary.net_savings);
  const maxBar = Math.max(originalCost, alternativeCost, 1);
  const originalPctWidth = Math.max((originalCost / maxBar) * 100, originalCost > 0 ? 4 : 0);
  const alternativePctWidth = Math.max((alternativeCost / maxBar) * 100, alternativeCost > 0 ? 4 : 0);
  const formattedCount = formatLocalizedNumber(totalComparisons, intlLocale);

  return (
    <section className="flex h-full flex-col justify-between space-y-5 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-[#172F27]">
            <TrendingDown className="h-5 w-5 shrink-0 text-[#145C46]" aria-hidden="true" />
            <span>{t("charts.costSummaryTitle")}</span>
          </h3>
          <p className="mt-1 text-sm text-[#485D55]">
            {totalComparisons === 1
              ? t("charts.costSummaryDescSingle", { count: formattedCount })
              : t("charts.costSummaryDescPlural", { count: formattedCount })}
          </p>
        </div>
        {summary.average_savings_percentage !== null && (
          <Badge variant="emerald">
            {t("charts.avgReductionBadge", { pct: formatPercentage(summary.average_savings_percentage) })}
          </Badge>
        )}
      </div>

      <figure className="space-y-4">
        <div className="space-y-3.5">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-[#485D55]">{t("charts.originalPrescribed")}</span>
              <span className="font-semibold tabular-nums text-[#172F27]">
                {formatLocalizedCurrency(
                  summary.original_total_cost,
                  summary.currency,
                  intlLocale,
                  t("common.unavailable")
                )}
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#F6F8F5] ring-1 ring-inset ring-[#D5E0DA]">
              <div
                className="h-full rounded-full bg-[#6E857D]"
                style={{ width: `${originalPctWidth}%` }}
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-[#485D55]">{t("charts.matchedExact")}</span>
              <span className="font-semibold tabular-nums text-[#145C46]">
                {formatLocalizedCurrency(
                  summary.alternative_total_cost,
                  summary.currency,
                  intlLocale,
                  t("common.unavailable")
                )}
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#EAF2ED] ring-1 ring-inset ring-[#C6D8CE]">
              <div
                className="h-full rounded-full bg-[#145C46]"
                style={{ width: `${alternativePctWidth}%` }}
              />
            </div>
          </div>
        </div>

        <figcaption className="text-xs leading-relaxed text-[#485D55]">{t("charts.costFigCaption")}</figcaption>
      </figure>

      <dl className="grid grid-cols-1 gap-3 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-3.5 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-[#485D55]">{t("charts.originalCost")}</dt>
          <dd className="mt-1 text-sm font-semibold tabular-nums text-[#172F27]">
            {formatLocalizedCurrency(
              summary.original_total_cost,
              summary.currency,
              intlLocale,
              t("common.unavailable")
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[#485D55]">{t("charts.alternativeCost")}</dt>
          <dd className="mt-1 text-sm font-semibold tabular-nums text-[#172F27]">
            {formatLocalizedCurrency(
              summary.alternative_total_cost,
              summary.currency,
              intlLocale,
              t("common.unavailable")
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[#485D55]">{t("charts.netSavings")}</dt>
          <dd
            className={`mt-1 text-sm font-bold tabular-nums ${
              netSavings >= 0 ? "text-[#145C46]" : "text-[#8A4B12]"
            }`}
          >
            {formatLocalizedCurrency(summary.net_savings, summary.currency, intlLocale, t("common.unavailable"))}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function MonthlySavingsChart({
  buckets,
  currency = "INR",
}: {
  buckets: MonthlySavingsBucket[];
  currency?: string;
}) {
  const { intlLocale, t } = useLanguage();
  const titleId = useId();
  const tableCaptionId = useId();
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const activeBucket =
    buckets.find((b) => b.month === selectedMonth) ?? buckets[buckets.length - 1] ?? null;

  // SVG chart coordinate system
  const svgHeight = 220;
  const padTop = 18;
  const padBottom = 34;
  const padLeft = 56;
  const padRight = 20;
  const plotHeight = svgHeight - padTop - padBottom;
  const slotWidth = buckets.length > 0 ? Math.max(88, Math.min(130, Math.floor(540 / buckets.length))) : 120;
  const svgWidth = Math.max(480, padLeft + padRight + buckets.length * slotWidth);

  const maxValue = useMemo(
    () =>
      Math.max(
        ...buckets.flatMap((b) => [
          toNumeric(b.original_cost),
          toNumeric(b.alternative_cost),
          Math.max(toNumeric(b.estimated_savings), 0),
        ]),
        1
      ),
    [buckets]
  );

  const yTicks = useMemo(
    () =>
      [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
        ratio,
        value: maxValue * ratio,
        y: padTop + plotHeight * (1 - ratio),
      })),
    [maxValue, plotHeight]
  );

  return (
    <section className="flex h-full flex-col justify-between space-y-5 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-[#172F27]">
            <BarChart3 className="h-5 w-5 shrink-0 text-[#145C46]" aria-hidden="true" />
            <span>{t("charts.monthlyTitle")}</span>
          </h3>
          <p className="mt-1 text-sm text-[#485D55]">{t("charts.monthlyDesc")}</p>
        </div>

        {buckets.length > 0 && (
          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            aria-expanded={showTable}
            className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg border border-[#6E857D] bg-white px-3.5 py-2 text-xs font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
          >
            <span>{showTable ? t("charts.hideDataTable") : t("charts.showDataTable")}</span>
            {showTable ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="space-y-4">
        {buckets.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#C6D8CE] bg-[#F6F8F5] px-4 py-10 text-center text-sm text-[#485D55]">
            {t("charts.emptyMonthly")}
          </div>
        ) : (
          <figure className="space-y-3.5">
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#485D55]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#6E857D]" aria-hidden="true" />
                {t("charts.originalCost")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#145C46]" aria-hidden="true" />
                {t("charts.alternativeCost")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#88BEA8] ring-1 ring-[#145C46]" aria-hidden="true" />
                {t("charts.estimatedSavings")}
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#D5E0DA] bg-[#F6F8F5]/60 p-2">
              <svg
                role="img"
                aria-labelledby={titleId}
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="h-56 min-w-[440px] w-full"
              >
                <title id={titleId}>
                  {buckets.length === 1
                    ? t("charts.chartTitleSingle", { count: formatLocalizedNumber(buckets.length, intlLocale) })
                    : t("charts.chartTitlePlural", { count: formatLocalizedNumber(buckets.length, intlLocale) })}
                </title>

                {yTicks.map((tick) => (
                  <g key={tick.ratio}>
                    <line
                      x1={padLeft}
                      y1={tick.y}
                      x2={svgWidth - padRight}
                      y2={tick.y}
                      stroke="#D5E0DA"
                      strokeDasharray={tick.ratio === 0 ? undefined : "3 3"}
                    />
                    <text
                      x={padLeft - 8}
                      y={tick.y + 4}
                      textAnchor="end"
                      fill="#485D55"
                      fontSize="10"
                      fontFamily="ui-sans-serif, system-ui, sans-serif"
                    >
                      {Math.round(tick.value)}
                    </text>
                  </g>
                ))}

                {buckets.map((bucket, idx) => {
                  const origVal = toNumeric(bucket.original_cost);
                  const altVal = toNumeric(bucket.alternative_cost);
                  const savVal = Math.max(toNumeric(bucket.estimated_savings), 0);

                  const origH = (origVal / maxValue) * plotHeight;
                  const altH = (altVal / maxValue) * plotHeight;
                  const savH = (savVal / maxValue) * plotHeight;

                  const groupCenterX = padLeft + idx * slotWidth + slotWidth / 2;
                  const barW = 16;
                  const gap = 4;
                  const startX = groupCenterX - (barW * 3 + gap * 2) / 2;
                  const baseY = padTop + plotHeight;
                  const isSelected = activeBucket?.month === bucket.month;

                  return (
                    <g
                      key={bucket.month}
                      role="button"
                      tabIndex={0}
                      aria-label={t("charts.bucketAria", {
                        label: bucket.label,
                        orig: formatLocalizedCurrency(
                          bucket.original_cost,
                          currency,
                          intlLocale,
                          t("common.unavailable")
                        ),
                        alt: formatLocalizedCurrency(
                          bucket.alternative_cost,
                          currency,
                          intlLocale,
                          t("common.unavailable")
                        ),
                        sav: formatLocalizedCurrency(
                          bucket.estimated_savings,
                          currency,
                          intlLocale,
                          t("common.unavailable")
                        ),
                      })}
                      onClick={() => setSelectedMonth(bucket.month)}
                      onFocus={() => setSelectedMonth(bucket.month)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedMonth(bucket.month);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {isSelected && (
                        <rect
                          x={groupCenterX - slotWidth / 2 + 6}
                          y={padTop - 6}
                          width={slotWidth - 12}
                          height={plotHeight + 12}
                          rx={6}
                          fill="#EAF2ED"
                          stroke="#B8CEC2"
                        />
                      )}

                      <rect
                        x={startX}
                        y={baseY - origH}
                        width={barW}
                        height={Math.max(origH, 2)}
                        rx={3}
                        fill="#6E857D"
                      />
                      <rect
                        x={startX + barW + gap}
                        y={baseY - altH}
                        width={barW}
                        height={Math.max(altH, 2)}
                        rx={3}
                        fill="#145C46"
                      />
                      <rect
                        x={startX + (barW + gap) * 2}
                        y={baseY - savH}
                        width={barW}
                        height={Math.max(savH, 2)}
                        rx={3}
                        fill="#88BEA8"
                        stroke="#145C46"
                        strokeWidth={1}
                      />
                      <text
                        x={groupCenterX}
                        y={baseY + 18}
                        textAnchor="middle"
                        fill={isSelected ? "#145C46" : "#172F27"}
                        fontWeight={isSelected ? "700" : "500"}
                        fontSize="11"
                        fontFamily="ui-sans-serif, system-ui, sans-serif"
                      >
                        {bucket.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {activeBucket && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-4 py-2.5 text-xs">
                <div className="font-semibold text-[#172F27]">
                  {activeBucket.comparison_count === 1
                    ? t("charts.selectedMonthSingle", {
                        label: activeBucket.label,
                        count: formatLocalizedNumber(activeBucket.comparison_count, intlLocale),
                      })
                    : t("charts.selectedMonthPlural", {
                        label: activeBucket.label,
                        count: formatLocalizedNumber(activeBucket.comparison_count, intlLocale),
                      })}
                </div>
                <div className="flex flex-wrap gap-4 tabular-nums">
                  <span className="text-[#485D55]">
                    {t("charts.originalShort")}{" "}
                    <strong className="text-[#172F27]">
                      {formatLocalizedCurrency(
                        activeBucket.original_cost,
                        currency,
                        intlLocale,
                        t("common.unavailable")
                      )}
                    </strong>
                  </span>
                  <span className="text-[#485D55]">
                    {t("charts.alternativeShort")}{" "}
                    <strong className="text-[#172F27]">
                      {formatLocalizedCurrency(
                        activeBucket.alternative_cost,
                        currency,
                        intlLocale,
                        t("common.unavailable")
                      )}
                    </strong>
                  </span>
                  <span className="text-[#145C46]">
                    {t("charts.savedShort")}{" "}
                    <strong>
                      {formatLocalizedCurrency(
                        activeBucket.estimated_savings,
                        currency,
                        intlLocale,
                        t("common.unavailable")
                      )}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            <figcaption className="text-xs leading-relaxed text-[#485D55]">
              {t("charts.monthlyFigCaption")}
            </figcaption>
          </figure>
        )}

        {showTable && buckets.length > 0 && (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="overflow-x-auto rounded-lg border border-[#D5E0DA]"
          >
            <Table>
              <caption id={tableCaptionId} className="sr-only">
                {t("charts.tableCaption")}
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("charts.colMonth")}</TableHead>
                  <TableHead>{t("charts.colComparisons")}</TableHead>
                  <TableHead>{t("charts.originalCost")}</TableHead>
                  <TableHead>{t("charts.alternativeCost")}</TableHead>
                  <TableHead>{t("charts.colEstimatedSavings")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {buckets.map((b) => (
                  <TableRow key={b.month}>
                    <TableCell className="font-medium text-[#172F27]">{b.label}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatLocalizedNumber(b.comparison_count, intlLocale)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatLocalizedCurrency(b.original_cost, currency, intlLocale, t("common.unavailable"))}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatLocalizedCurrency(b.alternative_cost, currency, intlLocale, t("common.unavailable"))}
                    </TableCell>
                    <TableCell className="font-semibold tabular-nums text-[#145C46]">
                      {formatLocalizedCurrency(b.estimated_savings, currency, intlLocale, t("common.unavailable"))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </section>
  );
}
