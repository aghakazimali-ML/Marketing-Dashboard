"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { apiRequest } from "@/lib/client/api";
import { SectionCard } from "@/components/ui/section-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/states";
import { formatMetric } from "@/lib/metrics/format";
import { DIMENSIONS, DIMENSION_LABEL, type Dimension } from "@/lib/searchconsole/dimensions";
import type { getReport } from "@/lib/searchconsole/queries";

type Report = Awaited<ReturnType<typeof getReport>>;
type Line = Report["rows"][number];

const select = "rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink";
const fmtPeriod = (p: { start: string; end: string }) => (p.start === p.end ? p.start : `${p.start} to ${p.end}`);
const val = (p: { start: string; end: string }) => `${p.start}_${p.end}`;

export function SearchReports({ channelId, refreshKey }: { channelId: string; refreshKey: number }) {
  const [dimension, setDimension] = useState<Dimension>("QUERY");
  const [period, setPeriod] = useState("");
  const [compare, setCompare] = useState("");
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ dimension });
    if (period) qs.set("period", period);
    if (compare) qs.set("compare", compare);
    if (channelId) qs.set("channelId", channelId);
    apiRequest<Report>(`/api/search-console/reports?${qs}`)
      .then((r) => { if (!cancelled) { setData(r); setError(null); } })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the report."); });
    return () => { cancelled = true; };
  }, [dimension, period, compare, channelId, refreshKey]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => !q || r.key.toLowerCase().includes(q));
  }, [data, filter]);

  const hasCompare = Boolean(data?.compare);
  const lengthsDiffer = hasCompare && data!.selected!.days !== data!.compare!.days;
  const cols: Column<Line>[] = [
    { key: "key", header: DIMENSION_LABEL[dimension], sortable: true, sortValue: (r) => r.key.toLowerCase(), render: (r) => <span className={clsx("break-all", dimension === "PAGE" && "font-mono text-xs")}>{r.key}</span> },
    { key: "clicks", header: "Clicks", align: "right", sortable: true, sortValue: (r) => r.clicks, render: (r) => formatMetric(r.clicks) },
    { key: "impressions", header: "Impressions", align: "right", sortable: true, sortValue: (r) => r.impressions, render: (r) => formatMetric(r.impressions) },
    { key: "ctr", header: "CTR", align: "right", sortable: true, sortValue: (r) => r.ctr, render: (r) => formatMetric(r.ctr, "percent") },
    { key: "position", header: "Position", align: "right", sortable: true, sortValue: (r) => r.position, render: (r) => (r.position === null ? "—" : r.position.toFixed(1)) },
    ...(hasCompare
      ? [
          { key: "before", header: "Clicks then", align: "right" as const, sortable: true, sortValue: (r: Line) => r.compare?.clicks ?? null, render: (r: Line) => (r.compare ? formatMetric(r.compare.clicks) : "—") },
          {
            key: "change", header: lengthsDiffer ? "Change / day" : "Change", align: "right" as const, sortable: true, sortValue: (r: Line) => r.clicksChangePct,
            render: (r: Line) => (r.compare === null ? <span className="text-muted">new</span> : r.clicksChangePct === null ? "—" : <span className={r.clicksChangePct >= 0 ? "text-up" : "text-down"}>{r.clicksChangePct > 0 ? "+" : ""}{r.clicksChangePct.toFixed(1)}%</span>),
          },
        ]
      : []),
  ];

  return (
    <SectionCard title="Queries, pages, countries and devices" subtitle="Search Console reports are exported per period, so pick which export to look at and optionally compare it with another.">
      <div role="tablist" aria-label="Report" className="mb-4 flex flex-wrap gap-1 rounded-full border border-line bg-card p-1 sm:inline-flex">
        {DIMENSIONS.map((d) => (
          <button key={d} role="tab" type="button" aria-selected={dimension === d} onClick={() => { setDimension(d); setPeriod(""); setCompare(""); }} className={clsx("rounded-full px-3 py-1.5 text-sm font-medium", dimension === d ? "bg-teal-600 text-on-accent" : "text-muted hover:text-ink")}>
            {DIMENSION_LABEL[d]}
          </button>
        ))}
      </div>

      {error ? <p role="alert" className="text-sm text-down">{error}</p> : null}
      {data && data.periods.length === 0 ? (
        <EmptyState title={`No ${DIMENSION_LABEL[dimension].toLowerCase()} imported yet`} body="Import a Search Console export that includes this report (Add data, Search Console)." />
      ) : data ? (
        <>
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sc-period" className="mb-1 block text-xs font-medium text-muted">Period</label>
              <select id="sc-period" className={clsx(select, "w-full")} value={data.selected ? val(data.selected) : ""} onChange={(e) => setPeriod(e.target.value)}>
                {data.periods.map((p) => <option key={val(p)} value={val(p)}>{fmtPeriod(p)} ({p.days} days)</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="sc-compare" className="mb-1 block text-xs font-medium text-muted">Compare with</label>
              <select id="sc-compare" className={clsx(select, "w-full")} value={compare} onChange={(e) => setCompare(e.target.value)}>
                <option value="">No comparison</option>
                {data.periods.filter((p) => !data.selected || val(p) !== val(data.selected)).map((p) => <option key={val(p)} value={val(p)}>{fmtPeriod(p)} ({p.days} days)</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="sc-filter" className="mb-1 block text-xs font-medium text-muted">Search in list</label>
              <input id="sc-filter" className={clsx(select, "w-full")} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${DIMENSION_LABEL[dimension].toLowerCase()}…`} />
            </div>
          </div>
          {lengthsDiffer ? <p className="mb-3 text-xs text-muted">The two periods have different lengths ({data.selected!.days} and {data.compare!.days} days), so changes are compared per day.</p> : null}
          <DataTable columns={cols} rows={rows} rowKey={(r) => r.key} caption={DIMENSION_LABEL[dimension]} emptyMessage="Nothing matches." pageSize={50} />
          <p className="mt-3 text-xs text-muted">
            {rows.length.toLocaleString()} {rows.length === 1 ? "row" : "rows"}{data.truncated ? " (largest 2,000 shown)" : ""}. Search Console leaves out rare and anonymised queries, so rows may not add up to the totals above.
          </p>
        </>
      ) : null}
    </SectionCard>
  );
}
