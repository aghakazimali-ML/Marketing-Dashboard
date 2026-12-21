"use client";

import { useEffect, useState } from "react";
import { SectionCard } from "@/components/ui/section-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { MetricCard } from "@/components/ui/metric-card";
import { formatMetric } from "@/lib/metrics/format";

type Row = { key: string; value: number };
type Payload = {
  periods: { channelId: string; start: string; end: string }[];
  selected: { channelId: string; start: string; end: string } | null;
  stats: Record<string, Row[]>;
  channelName: string | null;
  titles: Record<string, string>;
};
type Col = { kind: string; header: string; format?: "duration" | "percent" };
type Table = { id: string; title: string; hint: string; first: string; cols: Col[]; byVideo?: boolean };
const TABLES: Table[] = [
  { id: "videos", title: "Videos", hint: "Everything published, for the whole period", first: "Video", byVideo: true, cols: [
    { kind: "YT_VIEWS_BY_VIDEO", header: "Views" }, { kind: "YT_WATCH_HOURS_BY_VIDEO", header: "Watch hours" }, { kind: "YT_AVG_SEC_BY_VIDEO", header: "Avg. view", format: "duration" },
    { kind: "YT_SUBS_GAINED_BY_VIDEO", header: "Subs gained" }, { kind: "YT_SUBS_LOST_BY_VIDEO", header: "Subs lost" } ] },
  { id: "source", title: "Traffic sources", hint: "Where viewers came from", first: "Source", cols: [
    { kind: "YT_VIEWS_BY_SOURCE", header: "Views" }, { kind: "YT_WATCH_HOURS_BY_SOURCE", header: "Watch hours" }, { kind: "YT_AVG_SEC_BY_SOURCE", header: "Avg. view", format: "duration" },
    { kind: "YT_IMPRESSIONS_BY_SOURCE", header: "Impressions" }, { kind: "YT_CTR_BY_SOURCE", header: "CTR", format: "percent" } ] },
  { id: "country", title: "Countries", hint: "Views by country code", first: "Country", cols: [
    { kind: "YT_VIEWS_BY_COUNTRY", header: "Views" }, { kind: "YT_WATCH_HOURS_BY_COUNTRY", header: "Watch hours" }, { kind: "YT_AVG_SEC_BY_COUNTRY", header: "Avg. view", format: "duration" } ] },
];

type Merged = { key: string; v: (number | null)[] };
function merge(t: Table, stats: Payload["stats"]): Merged[] {
  const lead = stats[t.cols[0].kind];
  if (!lead?.length) return [];
  const maps = t.cols.map((c) => new Map((stats[c.kind] ?? []).map((r) => [r.key, r.value])));
  return lead.map((r) => ({ key: r.key, v: maps.map((m) => m.get(r.key) ?? null) }));
}

/** Tables YouTube Studio only exports for a whole period, so they ignore the date picker. */
export function YoutubePeriodReport() {
  const [data, setData] = useState<Payload | null>(null);
  const [period, setPeriod] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/website-stats?platform=YOUTUBE${period ? `&period=${period}` : ""}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Payload>) : Promise.reject()))
      .then((d) => !off && setData(d))
      .catch(() => !off && setFailed(true));
    return () => { off = true; };
  }, [period]);
  if (failed || !data || !data.selected) return null;
  const sel = `${data.selected.start}_${data.selected.end}`;
  const tot = (k: string) => data.stats.YT_TOTALS?.find((r) => r.key === k)?.value ?? null;
  const gained = tot("Subscribers gained");
  const lost = tot("Subscribers lost");
  const cards: { label: string; value: number | null; format?: "duration" | "percent" | "signed"; info: string }[] = [
    { label: "Watch time (hours)", value: tot("Watch time (hours)"), info: "Whole period, from YouTube Studio." },
    { label: "Subscribers gained", value: gained, info: "Whole period." },
    { label: "Net subscribers", value: gained !== null && lost !== null ? gained - lost : null, format: "signed", info: "Gained minus lost, whole period." },
    { label: "Avg. view duration", value: tot("Average view duration (sec)"), format: "duration", info: "Whole period." },
    { label: "Thumbnail CTR", value: tot("Thumbnail click-through rate (%)"), format: "percent", info: "Impressions that became views." },
    { label: "Stayed to watch", value: tot("Stayed to watch (%)"), format: "percent", info: "Share of viewers who did not swipe away (Shorts)." },
  ];
  const colsFor = (t: Table): Column<Merged>[] => [
    { key: "key", header: t.first, render: (r) => { const label = t.byVideo ? (data.titles[r.key] ?? r.key) : r.key; return <span title={label} className="block max-w-[14rem] truncate font-medium sm:max-w-sm">{label}</span>; } },
    ...t.cols.map((c, i): Column<Merged> => ({ key: c.kind, header: c.header, align: "right", sortable: true, sortValue: (r) => r.v[i], render: (r) => (r.v[i] === null ? "—" : formatMetric(r.v[i], c.format ?? "number")) })),
  ];
  return (
    <SectionCard title="YouTube period report" subtitle="Imported from YouTube Studio. These are given for a whole period, so they ignore the date picker.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label htmlFor="yt-period" className="text-sm text-muted">Period</label>
        <select id="yt-period" value={period || sel} onChange={(e) => setPeriod(e.target.value)} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
          {data.periods.map((p) => <option key={`${p.channelId}${p.start}${p.end}`} value={`${p.start}_${p.end}`}>{p.start} to {p.end}</option>)}
        </select>
        {data.channelName ? <span className="text-xs text-muted">{data.channelName}</span> : null}
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.filter((c) => c.value !== null).map((c, i) => <MetricCard key={c.label} index={i} label={c.label} value={c.value} format={c.format ?? "number"} reason="no_data" info={c.info} />)}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {TABLES.map((t) => ({ t, rows: merge(t, data.stats) })).filter((x) => x.rows.length).map(({ t, rows }) => (
          <div key={t.id} className={t.cols.length > 3 ? "lg:col-span-2" : undefined}>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t.title} <span className="font-normal text-muted">· {t.hint}</span></h3>
            <DataTable columns={colsFor(t)} rows={rows} rowKey={(r) => r.key} caption={t.title} pageSize={10} />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
