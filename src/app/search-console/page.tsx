"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { AppShell } from "@/components/layout/app-shell";
import { MetricCard } from "@/components/ui/metric-card";
import { SectionCard } from "@/components/ui/section-card";
import { TrendChart } from "@/components/ui/charts";
import { EmptyState } from "@/components/ui/states";
import { ErrorState, LoadingState, useRangeFetch } from "@/components/hooks/use-range-fetch";
import { useAuth } from "@/components/providers/auth-provider";
import { SearchReports } from "@/components/search/reports";
import { deltaPct } from "@/lib/metrics/totals";
import type { DayPoint, Totals } from "@/lib/searchconsole/queries";

type Payload = {
  channels: { id: string; name: string }[];
  coverage: { first: string | null; last: string | null; days: number };
  days: DayPoint[];
  totals: Totals;
  previous: Totals | null;
  previousDays: DayPoint[];
  haveDays: number;
  needDays: number;
  previousHaveDays: number;
  previousNeedDays: number;
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
};

const DAY = 86_400_000;
const utc = (s: string) => new Date(`${s}T00:00:00Z`).getTime();

export default function SearchConsolePage() {
  return (
    <AppShell title="Search Console" subtitle="Clicks, impressions and rankings from Google Search">
      <Content />
    </AppShell>
  );
}

function Content() {
  const user = useAuth();
  const [compare, setCompare] = useState<"prev" | "year">("prev");
  const [channelId, setChannelId] = useState("");
  const { data, loading, error, retry } = useRangeFetch<Payload>("/api/search-console", { compare, ...(channelId ? { channelId } : {}) });

  const chart = useMemo(() => {
    if (!data) return [];
    const start = utc(data.range.from);
    const prevStart = utc(data.previousRange.from);
    const prevByOffset = new Map(data.previousDays.map((d) => [Math.round((utc(d.date) - prevStart) / DAY), d]));
    const long = data.days.length > 200;
    const label = (s: string) => new Date(utc(s)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(long ? { year: "2-digit" } : {}), timeZone: "UTC" });
    // The previous period is drawn on the same x axis: day N of this range against day N of the earlier one.
    return data.days.map((d) => {
      const p = prevByOffset.get(Math.round((utc(d.date) - start) / DAY));
      return { label: label(d.date), clicks: d.clicks, impressions: d.impressions, prevClicks: p?.clicks ?? null, prevImpressions: p?.impressions ?? null };
    });
  }, [data]);

  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={retry} />;

  if (data.coverage.days === 0) {
    return (
      <EmptyState
        title="No Search Console data yet"
        body="Export your Performance report from Google Search Console and upload the .zip under Add data. Daily totals, queries, pages, countries and devices are stored so you can filter and compare any period."
        action={user?.role === "ADMIN" ? { label: "Add Search Console data", href: "/data" } : undefined}
      />
    );
  }

  const t = data.totals;
  const p = data.previous;
  // A change is only meaningful when the earlier period is (almost) fully covered by stored data.
  const prevComplete = Boolean(p) && data.previousHaveDays >= data.previousNeedDays * 0.95;
  const d = (k: keyof Totals) => (p ? (prevComplete ? deltaPct(t[k], p[k]) : null) : undefined);
  const compareLabel = compare === "year" ? "the same dates a year earlier" : "the previous period";
  const outside = data.days.length === 0;
  const prevLabel = compare === "year" ? "Same period last year" : "Previous period";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          {data.channels.length > 1 ? (
            <div>
              <label htmlFor="sc-ch" className="mb-1 block text-xs font-medium text-muted">Website</label>
              <select id="sc-ch" value={channelId} onChange={(e) => setChannelId(e.target.value)} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
                <option value="">All websites</option>
                {data.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          ) : null}
          <div>
            <span className="mb-1 block text-xs font-medium text-muted">Compare with</span>
            <div role="group" aria-label="Compare with" className="inline-flex rounded-full border border-line bg-card p-1">
              {([["prev", "Previous period"], ["year", "Same period last year"]] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={compare === v} onClick={() => setCompare(v)} className={clsx("rounded-full px-3 py-1.5 text-sm font-medium", compare === v ? "bg-teal-600 text-on-accent" : "text-muted hover:text-ink")}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-xs text-muted">Data stored: {data.coverage.first} to {data.coverage.last} ({data.coverage.days.toLocaleString()} days)</p>
      </div>

      {!outside && data.haveDays < data.needDays * 0.95 ? (
        <p role="status" className="rounded-2xl border border-line bg-sand-50 px-4 py-3 text-sm text-muted">Data is stored for {data.haveDays} of the {data.needDays} days in this range, so the totals cover only those days.</p>
      ) : null}
      {!outside && p && !prevComplete ? (
        <p role="status" className="rounded-2xl border border-line bg-sand-50 px-4 py-3 text-sm text-muted">Only {data.previousHaveDays} of the {data.previousNeedDays} days of {compareLabel} are stored, so no percentage change is shown. Import an earlier export to enable it.</p>
      ) : null}
      {outside ? (
        <EmptyState title="No data in this date range" body={`Search Console data is stored from ${data.coverage.first} to ${data.coverage.last}. Choose a range inside it with the date picker above.`} />
      ) : (
        <>
          <section aria-label="Search key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard featured index={0} label="Clicks" value={t.clicks} compact delta={d("clicks")} info={`Times people clicked through to your site from Google Search. Change is vs ${compareLabel}.`} />
            <MetricCard index={1} label="Impressions" value={t.impressions} compact delta={d("impressions")} info="Times your pages appeared in search results." />
            <MetricCard index={2} label="Average CTR" value={t.ctr} format="percent" delta={d("ctr")} info="Clicks divided by impressions." />
            <MetricCard index={3} label="Average position" value={t.position} delta={d("position")} lowerIsBetter hint="Lower is better" info="Average ranking position, weighted by impressions." />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Clicks over time" subtitle={p ? `Dashed line: ${prevLabel.toLowerCase()}` : "No earlier data to compare with"}>
              <TrendChart data={chart} xKey="label" series={[{ key: "clicks", color: "var(--chart-1)", name: "Clicks" }, ...(p ? [{ key: "prevClicks", color: "var(--chart-2)", name: prevLabel, dashed: true }] : [])]} summary="Daily Search Console clicks." />
            </SectionCard>
            <SectionCard title="Impressions over time" subtitle={p ? `Dashed line: ${prevLabel.toLowerCase()}` : "No earlier data to compare with"}>
              <TrendChart data={chart} xKey="label" series={[{ key: "impressions", color: "var(--chart-1)", name: "Impressions" }, ...(p ? [{ key: "prevImpressions", color: "var(--chart-2)", name: prevLabel, dashed: true }] : [])]} summary="Daily Search Console impressions." />
            </SectionCard>
          </div>
        </>
      )}

      <SearchReports channelId={channelId} refreshKey={0} />
    </div>
  );
}
