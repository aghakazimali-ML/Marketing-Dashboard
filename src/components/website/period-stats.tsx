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

type Table = { id: string; title: string; hint: string; first: string; cols: { kind: StatKind; header: string; format?: "duration" }[] };
const TABLES: Table[] = [
  { id: "sessions", title: STAT_LABEL.SESSIONS_BY_CHANNEL, hint: "Sessions by default channel group", first: "Channel", cols: [{ kind: "SESSIONS_BY_CHANNEL", header: "Sessions" }] },
  { id: "newusers", title: STAT_LABEL.NEW_USERS_BY_CHANNEL, hint: "How new users first found you", first: "Channel", cols: [{ kind: "NEW_USERS_BY_CHANNEL", header: "New users" }] },
  { id: "country", title: STAT_LABEL.USERS_BY_COUNTRY, hint: "Active users by country code", first: "Country", cols: [{ kind: "USERS_BY_COUNTRY", header: "Users" }] },
  {
    id: "pages",
    title: "Pages",
    hint: "Most viewed pages",
    first: "Page",
    cols: [
      { kind: "VIEWS_BY_PAGE", header: "Views" },
      { kind: "PAGE_USERS", header: "Users" },
      { kind: "PAGE_KEY_EVENTS", header: "Key events" },
      { kind: "PAGE_ENGAGEMENT_SEC", header: "Avg. engagement", format: "duration" },
    ],
  },
  { id: "events", title: "Events", hint: "Every GA4 event", first: "Event", cols: [{ kind: "EVENT_COUNT", header: "Count" }, { kind: "EVENT_USERS", header: "Users" }] },
  { id: "key", title: STAT_LABEL.KEY_EVENTS, hint: "Events marked as key events", first: "Key event", cols: [{ kind: "KEY_EVENTS", header: "Count" }] },
];

type Merged = { key: string; v: (number | null)[] };
function merge(t: Table, stats: Payload["stats"]): Merged[] {
  const lead = stats[t.cols[0].kind];
  if (!lead?.length) return [];
  const maps = t.cols.map((c) => new Map((stats[c.kind] ?? []).map((r) => [r.key, r.value])));
  return lead.map((r) => ({ key: r.key, v: maps.map((m, i) => (i === 0 ? r.value : (m.get(r.key) ?? null))) }));
}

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
  const colsFor = (t: Table): Column<Merged>[] => [
    { key: "key", header: t.first, render: (r) => <span title={r.key} className="block max-w-[14rem] truncate font-medium sm:max-w-sm">{r.key}</span> },
    ...t.cols.map((c, i): Column<Merged> => ({
      key: c.kind,
      header: c.header,
      align: "right",
      sortable: true,
      sortValue: (r) => r.v[i],
      render: (r) => (r.v[i] === null ? "—" : c.format === "duration" ? formatMetric(r.v[i], "duration") : formatMetric(r.v[i])),
    })),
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
        {TABLES.map((t) => ({ t, rows: merge(t, data.stats) })).filter((x) => x.rows.length).map(({ t, rows }) => (
          <div key={t.id} className={t.cols.length > 2 ? "lg:col-span-2" : undefined}>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t.title} <span className="font-normal text-muted">· {t.hint}</span></h3>
            <DataTable columns={colsFor(t)} rows={rows} rowKey={(r) => r.key} caption={t.title} pageSize={10} />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
