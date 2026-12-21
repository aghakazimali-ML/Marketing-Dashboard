"use client";

import { useEffect, useState } from "react";
import { SectionCard } from "@/components/ui/section-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { MetricCard } from "@/components/ui/metric-card";
import { STAT_LABEL, type StatKind } from "@/lib/analytics/labels";
import { formatMetric } from "@/lib/metrics/format";

type Row = { key: string; value: number };
type Payload = {
  periods: { channelId: string; start: string; end: string }[];
  selected: { channelId: string; start: string; end: string } | null;
  stats: Partial<Record<StatKind, Row[]>>;
  channelName: string | null;
};

const TABLES: { kind: StatKind; first: string; hint: string }[] = [
  { kind: "SESSIONS_BY_CHANNEL", first: "Channel", hint: "Sessions by default channel group" },
  { kind: "NEW_USERS_BY_CHANNEL", first: "Channel", hint: "How new users first found you" },
  { kind: "USERS_BY_COUNTRY", first: "Country", hint: "Active users by country code" },
  { kind: "VIEWS_BY_PAGE", first: "Page", hint: "Most viewed pages" },
  { kind: "EVENT_COUNT", first: "Event", hint: "Every GA4 event" },
  { kind: "KEY_EVENTS", first: "Key event", hint: "Events marked as key events" },
];

/** GA4 tables that Google only exports for a whole period. Shown with their own period, not the date picker's. */
export function PeriodStats() {
  const [data, setData] = useState<Payload | null>(null);
  const [period, setPeriod] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    fetch(`/api/website-stats${period ? `?period=${period}` : ""}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Payload>) : Promise.reject()))
      .then((d) => !off && setData(d))
      .catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
  }, [period]);

  if (failed || !data || !data.selected) return null;
  const sel = `${data.selected.start}_${data.selected.end}`;
  const bounce = data.stats.BOUNCE_RATE?.[0]?.value ?? null;
  const cols = (first: string): Column<Row>[] => [
    { key: "key", header: first, render: (r) => <span className="font-medium">{r.key}</span> },
    { key: "value", header: "Total", align: "right", sortable: true, sortValue: (r) => r.value, render: (r) => formatMetric(r.value) },
  ];

  return (
    <SectionCard title="Google Analytics period report" subtitle="Imported tables. GA4 only gives these for a whole period, so they ignore the date picker.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label htmlFor="ga-period" className="text-sm text-muted">Period</label>
        <select id="ga-period" value={period || sel} onChange={(e) => setPeriod(e.target.value)} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
          {data.periods.map((p) => <option key={`${p.channelId}${p.start}${p.end}`} value={`${p.start}_${p.end}`}>{p.start} to {p.end}</option>)}
        </select>
        {data.channelName ? <span className="text-xs text-muted">{data.channelName}</span> : null}
      </div>
      {bounce !== null ? (
        <div className="mb-5 max-w-xs">
          <MetricCard index={0} label="Bounce rate (whole period)" value={bounce} format="percent" reason="no_data" info="Source: GA4 Reports snapshot, for the whole period shown." />
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        {TABLES.filter((t) => data.stats[t.kind]?.length).map((t) => (
          <div key={t.kind}>
            <h3 className="mb-2 text-sm font-semibold text-ink">{STAT_LABEL[t.kind]} <span className="font-normal text-muted">· {t.hint}</span></h3>
            <DataTable columns={cols(t.first)} rows={data.stats[t.kind]!} rowKey={(r) => r.key} caption={STAT_LABEL[t.kind]} pageSize={10} />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
