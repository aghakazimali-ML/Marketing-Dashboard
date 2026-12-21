"use client";

import { SectionCard } from "@/components/ui/section-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { useRangeFetch } from "@/components/hooks/use-range-fetch";
import { formatMetric } from "@/lib/metrics/format";
import { deltaPct } from "@/lib/metrics/totals";

type Row = { key: string; views: number; previous: number | null };
type Payload = { sources: Row[]; countries: Row[] };

function cols(first: string, total: number): Column<Row>[] {
  return [
    { key: "key", header: first, render: (r) => <span className="font-medium">{r.key}</span> },
    { key: "views", header: "Views", align: "right", sortable: true, sortValue: (r) => r.views, render: (r) => formatMetric(r.views) },
    { key: "share", header: "Share", align: "right", sortable: true, sortValue: (r) => r.views, render: (r) => formatMetric(total ? Math.round((r.views / total) * 1000) / 10 : null, "percent") },
    { key: "chg", header: "vs previous", align: "right", sortable: true, sortValue: (r) => deltaPct(r.views, r.previous), render: (r) => formatMetric(deltaPct(r.views, r.previous), "percent") },
  ];
}

/** Views by traffic source and country for the date picker's range, from the imported daily chart data. */
export function YoutubeBreakdown() {
  const { data } = useRangeFetch<Payload>("/api/youtube/breakdown");
  if (!data || (!data.sources.length && !data.countries.length)) return null;
  const sum = (rows: Row[]) => rows.reduce((s, r) => s + r.views, 0);
  return (
    <SectionCard title="Views by source and country" subtitle="For the selected dates, compared with the period before.">
      <div className="grid gap-6 lg:grid-cols-2">
        {data.sources.length ? <DataTable columns={cols("Traffic source", sum(data.sources))} rows={data.sources} rowKey={(r) => r.key} caption="Views by traffic source" pageSize={10} /> : null}
        {data.countries.length ? <DataTable columns={cols("Country", sum(data.countries))} rows={data.countries} rowKey={(r) => r.key} caption="Views by country" pageSize={10} /> : null}
      </div>
    </SectionCard>
  );
}
