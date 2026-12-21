"use client";

import { use, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { AppShell } from "@/components/layout/app-shell";
import { MetricCard } from "@/components/ui/metric-card";
import { SectionCard } from "@/components/ui/section-card";
import { TrendChart } from "@/components/ui/charts";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/states";
import { PlatformBadge } from "@/components/ui/platform-badge";
import { ErrorState, LoadingState, useRangeFetch } from "@/components/hooks/use-range-fetch";
import { LinkedInAudience } from "@/components/linkedin/audience";
import { formatMetric } from "@/lib/metrics/format";
import { deltaPct } from "@/lib/metrics/totals";
import type { AggregatedChannelMetrics, PostRow } from "@/lib/metrics/queries";

type Detail = {
  range: { label: string };
  previousComparable: boolean;
  channel: { id: string; name: string; platform: string; handle: string | null; pageUrl: string | null };
  current: AggregatedChannelMetrics | null;
  previous: AggregatedChannelMetrics | null;
  series: { label: string; impressions: number | null; engagement: number | null; followers: number | null }[];
  grain: "day" | "week" | "month";
  posts: (Omit<PostRow, "publishedAt"> & { publishedAt: string })[];
};

export default function ChannelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppShell title="Page details" subtitle="One page on its own">
      <ChannelContent id={id} />
    </AppShell>
  );
}

function ChannelContent({ id }: { id: string }) {
  const [grain, setGrain] = useState<"day" | "week" | "month">("day");
  const { data, loading, error, retry } = useRangeFetch<Detail>(`/api/channel-detail/${id}`, { grain });
  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={retry} />;

  const { channel: ch, current: c, previous: p } = data;
  const d = (k: "impressions" | "engagement" | "clicks" | "newFollowers" | "engagementRate" | "reach") => (c && p && data.previousComparable ? deltaPct(c[k], p[k]) : undefined);
  const back = ch.platform === "LINKEDIN" ? { href: "/linkedin", label: "All LinkedIn pages" } : { href: "/", label: "Overview" };

  const cols: Column<Detail["posts"][number]>[] = [
    { key: "post", header: "Post", render: (r) => <span className="line-clamp-2 max-w-md">{r.permalink ? <a href={r.permalink} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{r.title || "Untitled"}</a> : r.title || "Untitled"}</span> },
    { key: "date", header: "Published", sortable: true, sortValue: (r) => new Date(r.publishedAt).getTime(), render: (r) => format(new Date(r.publishedAt), "MMM d, yyyy") },
    { key: "imp", header: "Impressions", align: "right", sortable: true, sortValue: (r) => r.impressions, render: (r) => formatMetric(r.impressions) },
    { key: "clk", header: "Clicks", align: "right", sortable: true, sortValue: (r) => r.clicks, render: (r) => formatMetric(r.clicks) },
    { key: "eng", header: "Engagement", align: "right", sortable: true, sortValue: (r) => r.engagement, render: (r) => formatMetric(r.engagement) },
    { key: "er", header: "Eng. rate", align: "right", sortable: true, sortValue: (r) => r.engagementRate, render: (r) => formatMetric(r.engagementRate, "percent") },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={back.href} className="text-sm text-muted hover:text-ink">← {back.label}</Link>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 font-display text-2xl text-navy-900">{ch.name} <PlatformBadge platform={ch.platform} /></h2>
        </div>
        {ch.pageUrl ? <a href={ch.pageUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-teal-600 underline-offset-2 hover:underline">Open the page</a> : null}
      </div>

      {!c ? (
        <EmptyState title="No numbers in this period" body={`${ch.name} has no stored days in ${data.range.label}. Pick a wider period, or add data on the Add data page.`} />
      ) : (
        <>
          <section aria-label="Key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard featured index={0} label="Impressions" value={c.impressions} compact delta={d("impressions")} reason="no_data" />
            <MetricCard index={1} label="Engagement" value={c.engagement} compact delta={d("engagement")} reason="no_data" />
            <MetricCard index={2} label="Engagement rate" value={c.engagementRate} format="percent" delta={d("engagementRate")} reason="no_data" />
            <MetricCard index={3} label="Clicks" value={c.clicks} compact delta={d("clicks")} reason="no_data" />
            <MetricCard index={4} label="New followers" value={c.newFollowers} format="signed" delta={d("newFollowers")} reason="no_data" />
            <MetricCard index={5} label="Reach" value={c.reach} compact delta={d("reach")} reason="no_data" />
          </section>

          <SectionCard title="Trend" subtitle={`${ch.name} only · ${data.range.label}`}>
            <div className="mb-3 flex items-center gap-2">
              <label htmlFor="ch-grain" className="text-xs font-semibold uppercase tracking-wide text-muted">Grain</label>
              <select id="ch-grain" value={grain} onChange={(e) => setGrain(e.target.value as typeof grain)} className="rounded-xl border border-line bg-surface px-2 py-1.5 text-sm text-ink">
                <option value="day">Daily</option>
                <option value="week">Weekly</option>
                <option value="month">Monthly</option>
              </select>
            </div>
            {data.series.length ? (
              <TrendChart data={data.series} xKey="label" series={[{ key: "impressions", color: "var(--chart-1)", name: "Impressions" }, { key: "engagement", color: "var(--chart-2)", name: "Engagement", dashed: true }]} summary={`Impressions and engagement for ${ch.name}.`} />
            ) : (
              <EmptyState title="No trend data" body="No daily rows are stored for this page in the selected period." />
            )}
          </SectionCard>
        </>
      )}

      <SectionCard title="Posts" subtitle="Posts published in the selected period, best engagement first">
        {data.posts.length ? <DataTable columns={cols} rows={data.posts} rowKey={(r) => r.id} caption={`Posts of ${ch.name}`} pageSize={15} /> : <EmptyState title="No posts in this period" body="Posts appear after a fetch or an import finds content published in this period." />}
      </SectionCard>

      <LinkedInAudience channelId={ch.id} />
    </div>
  );
}
