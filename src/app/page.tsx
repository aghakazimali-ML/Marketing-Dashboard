"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { AppShell } from "@/components/layout/app-shell";
import { MetricCard } from "@/components/ui/metric-card";
import { SectionCard, InsightPill } from "@/components/ui/section-card";
import { ShareDonut, TrendChart } from "@/components/ui/charts";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/states";
import { FirstRunChecklist } from "@/components/ui/first-run";
import { PlatformBadge, platformLabel } from "@/components/ui/platform-badge";
import { ErrorState, LoadingState, useRangeFetch } from "@/components/hooks/use-range-fetch";
import { useAuth } from "@/components/providers/auth-provider";
import { formatMetric } from "@/lib/metrics/format";
import { deltaPct } from "@/lib/metrics/totals";
import { FORMULAS } from "@/lib/metrics/catalog";

type Total = { value: number | null; platforms: string[]; delta?: number | null };
type OverviewData = {
  hasChannels: boolean;
  lastSuccessAt: string | null;
  totals: Record<"followers" | "impressions" | "reach" | "engagement" | "clicks" | "newFollowers" | "engagementRate" | "websiteUsers" | "websiteSessions", Total>;
  byPlatform: {
    platform: string;
    connected: boolean;
    followers: number | null;
    newFollowers: number | null;
    impressions: number | null;
    engagement: number | null;
    reach: number | null;
    clicks: number | null;
    engagementRate: number | null;
  }[];
  byChannel: { channelId: string; name: string; platform: string; impressions: number | null; engagement: number | null; clicks: number | null; newFollowers: number | null; engagementRate: number | null; postCount: number | null }[];
  bestPlatform: { platform: string; engagementRate: number | null } | null;
  bestLinkedIn: { name: string; engagementRate: number | null; impressions: number | null } | null;
  topPost: { title: string | null; platform: string; channelName: string; engagement: number | null; publishedAt: string } | null;
  series: { label: string; impressions: number | null; engagement: number | null; followers: number | null }[];
  grain: "day" | "week" | "month";
  websiteConnected: boolean;
};

const PLATFORM_COLOR: Record<string, string> = {
  LINKEDIN: "var(--platform-linkedin)",
  FACEBOOK: "var(--platform-facebook)",
  INSTAGRAM: "var(--platform-instagram)",
  YOUTUBE: "var(--platform-youtube)",
};
const PLATFORM_OPTIONS = ["", "LINKEDIN", "FACEBOOK", "INSTAGRAM", "YOUTUBE"];
type SeriesKey = "impressions" | "engagement" | "followers";
const SERIES: Record<SeriesKey, { name: string; color: string; dashed?: boolean }> = {
  impressions: { name: "Impressions", color: "var(--chart-1)" },
  engagement: { name: "Engagement", color: "var(--chart-2)", dashed: true },
  followers: { name: "Followers", color: "var(--chart-3)" },
};

export default function OverviewPage() {
  return (
    <AppShell title="Executive Overview" subtitle="Cross-channel performance at a glance">
      <OverviewContent />
    </AppShell>
  );
}

function OverviewContent() {
  const user = useAuth();
  const [platform, setPlatform] = useState("");
  const [grain, setGrain] = useState<"day" | "week" | "month">("day");
  const [shown, setShown] = useState<Record<SeriesKey, boolean>>({ impressions: true, engagement: true, followers: false });

  const { data, loading, error, retry } = useRangeFetch<OverviewData>("/api/overview", { grain, ...(platform ? { platform } : {}) });

  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={retry} />;

  const t = data.totals;
  const connectedSocial = data.byPlatform.some((p) => p.connected);
  const noData = (key: keyof OverviewData["totals"]) => (key.startsWith("website") ? !data.websiteConnected : !connectedSocial);
  const reasonOf = (key: keyof OverviewData["totals"]) => (noData(key) ? ("not_connected" as const) : ("no_data" as const));
  const card = (label: string, key: keyof OverviewData["totals"], opts: { format?: "number" | "percent"; compact?: boolean; info?: string; featured?: boolean; index?: number } = {}) => (
    <MetricCard
      label={label}
      featured={opts.featured}
      index={opts.index}
      value={t[key].value}
      format={opts.format}
      compact={opts.compact}
      delta={t[key].delta}
      reason={reasonOf(key)}
      info={opts.info}
      includes={t[key].platforms.length > 1 || (t[key].platforms.length === 1 && connectedSocial && data.byPlatform.filter((p) => p.connected).length > 1) ? t[key].platforms : undefined}
    />
  );

  const hasAnyValue = data.series.length > 0 || Object.values(t).some((v) => v.value !== null);
  const engagementShare = data.byPlatform
    .filter((p) => p.connected && typeof p.engagement === "number" && p.engagement > 0)
    .map((p) => ({ name: platformLabel(p.platform), value: p.engagement as number, color: PLATFORM_COLOR[p.platform] ?? "var(--chart-1)" }));
  const seriesKeys = (Object.keys(SERIES) as SeriesKey[]).filter((k) => shown[k]);

  const platformColumns: Column<OverviewData["byPlatform"][number]>[] = [
    { key: "platform", header: "Platform", render: (r) => <PlatformBadge platform={r.platform} /> },
    { key: "followers", header: "Followers", align: "right", sortable: true, sortValue: (r) => r.followers, render: (r) => formatMetric(r.followers) },
    { key: "new", header: "New", align: "right", sortable: true, sortValue: (r) => r.newFollowers, render: (r) => formatMetric(r.newFollowers, "signed") },
    { key: "imp", header: "Impressions", align: "right", sortable: true, sortValue: (r) => r.impressions, render: (r) => formatMetric(r.impressions, "number", true) },
    { key: "eng", header: "Engagement", align: "right", sortable: true, sortValue: (r) => r.engagement, render: (r) => formatMetric(r.engagement, "number", true) },
    { key: "er", header: "Eng. rate", align: "right", sortable: true, sortValue: (r) => r.engagementRate, render: (r) => (r.connected ? formatMetric(r.engagementRate, "percent") : "Not connected") },
  ];

  const channelColumns: Column<OverviewData["byChannel"][number]>[] = [
    { key: "name", header: "Page", sortable: true, sortValue: (r) => r.name, render: (r) => <Link href={`/channel/${r.channelId}`} className="font-medium text-navy-900 underline-offset-2 hover:underline">{r.name}</Link> },
    { key: "platform", header: "Platform", render: (r) => <PlatformBadge platform={r.platform} /> },
    { key: "imp", header: "Impressions", align: "right", sortable: true, sortValue: (r) => r.impressions, render: (r) => formatMetric(r.impressions, "number", true) },
    { key: "eng", header: "Engagement", align: "right", sortable: true, sortValue: (r) => r.engagement, render: (r) => formatMetric(r.engagement, "number", true) },
    { key: "er", header: "Eng. rate", align: "right", sortable: true, sortValue: (r) => r.engagementRate, render: (r) => formatMetric(r.engagementRate, "percent") },
    { key: "clk", header: "Clicks", align: "right", sortable: true, sortValue: (r) => r.clicks, render: (r) => formatMetric(r.clicks) },
    { key: "new", header: "New followers", align: "right", sortable: true, sortValue: (r) => r.newFollowers, render: (r) => formatMetric(r.newFollowers, "signed") },
  ];

  return (
    <div className="space-y-6">
      {!data.hasChannels || !hasAnyValue ? (
        <FirstRunChecklist hasChannels={data.hasChannels} hasData={hasAnyValue} isAdmin={user?.role === "ADMIN"} />
      ) : null}

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        {card("Total Followers", "followers", { featured: true, index: 0, compact: true, info: "Lifetime total: the latest follower count of every page. It does not change with the date range; New Followers shows growth inside the range." })}
        {card("Impressions", "impressions", { index: 1, compact: true, info: "Views/impressions as each platform reports them. YouTube does not provide impressions, so it is excluded." })}
        {card("Reach", "reach", { index: 2, compact: true, info: "Unique accounts reached, where the platform provides it." })}
        {card("Engagement", "engagement", { index: 3, compact: true, info: "LinkedIn: likes+comments+shares+clicks · Instagram: likes+comments+shares+saves · YouTube: likes+comments+shares." })}
        {card("Total Clicks", "clicks", { index: 4, compact: true })}
        {card("New Followers", "newFollowers", { index: 5, info: FORMULAS.newFollowers })}
        {card("Avg Engagement Rate", "engagementRate", { index: 6, format: "percent", info: "Engagement ÷ impressions across platforms that report both. Instagram is shown on its own page (÷ reach)." })}
        {card("Website Users", "websiteUsers", { index: 7, compact: true, info: "Sum of daily active users (a person visiting on several days counts once per day)." })}
        {card("Sessions", "websiteSessions", { index: 8, compact: true })}
      </section>

      <div className="rise grid gap-3 md:grid-cols-3" style={{ "--i": 9 } as CSSProperties}>
        <InsightPill label="Highest engagement rate (definitions differ by platform)" value={data.bestPlatform ? `${platformLabel(data.bestPlatform.platform)} (${formatMetric(data.bestPlatform.engagementRate, "percent")} ER)` : "—"} />
        <InsightPill label="Best LinkedIn page" value={data.bestLinkedIn ? `${data.bestLinkedIn.name} (${formatMetric(data.bestLinkedIn.engagementRate, "percent")} ER)` : "—"} />
        <InsightPill label="Top post this period" value={data.topPost ? `${data.topPost.channelName} · ${formatMetric(data.topPost.engagement, "number", true)} eng.` : "—"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <SectionCard title="Performance trend" subtitle="Daily rows summed across the selected channels">
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <label className="text-xs text-muted">
                <span className="mb-1 block font-semibold uppercase tracking-wide">Platform</span>
                <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="rounded-xl border border-line bg-surface px-2 py-1.5 text-sm text-ink">
                  {PLATFORM_OPTIONS.map((p) => (
                    <option key={p || "all"} value={p}>{p ? platformLabel(p) : "All platforms"}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-muted">
                <span className="mb-1 block font-semibold uppercase tracking-wide">Grain</span>
                <select value={grain} onChange={(e) => setGrain(e.target.value as typeof grain)} className="rounded-xl border border-line bg-surface px-2 py-1.5 text-sm text-ink">
                  <option value="day">Daily</option>
                  <option value="week">Weekly</option>
                  <option value="month">Monthly</option>
                </select>
              </label>
              <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <legend className="sr-only">Series</legend>
                {(Object.keys(SERIES) as SeriesKey[]).map((k) => (
                  <label key={k} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={shown[k]} onChange={(e) => setShown((s) => ({ ...s, [k]: e.target.checked }))} />
                    {SERIES[k].name}
                  </label>
                ))}
              </fieldset>
            </div>
            {data.series.length ? (
              <TrendChart
                data={data.series}
                xKey="label"
                series={seriesKeys.map((k) => ({ key: k, color: SERIES[k].color, name: SERIES[k].name, dashed: SERIES[k].dashed }))}
                summary={`${seriesKeys.map((k) => SERIES[k].name).join(", ")} for ${platform ? platformLabel(platform) : "all platforms"}, ${grain === "day" ? "daily" : grain === "week" ? "weekly" : "monthly"}.`}
              />
            ) : (
              <EmptyState title="No trend data yet" body="Add data for a channel to see daily history here." action={user?.role === "ADMIN" ? { label: "Add data", href: "/data" } : undefined} />
            )}
          </SectionCard>
        </div>
        <div className="space-y-6 lg:col-span-2">
          <SectionCard title="Top post highlight" subtitle="Highest engagement in selected period">
            {data.topPost ? (
              <div className="space-y-3">
                <p className="text-[11px] font-semibold tracking-wide text-teal-600 uppercase">
                  {platformLabel(data.topPost.platform)} · {data.topPost.channelName}
                </p>
                <p className="font-display text-xl leading-snug text-navy-900">{data.topPost.title}</p>
                <p className="text-sm text-muted">
                  {format(new Date(data.topPost.publishedAt), "MMM d, yyyy")} · {formatMetric(data.topPost.engagement)} total engagement
                </p>
              </div>
            ) : (
              <EmptyState title="No posts to show" body="Posts appear after you add or upload posts published in this period." />
            )}
          </SectionCard>
          {engagementShare.length ? (
            <SectionCard title="Engagement by platform" subtitle="Share of total engagement in the selected period">
              <ShareDonut data={engagementShare} totalLabel="Engagement" />
            </SectionCard>
          ) : null}
        </div>
      </div>

      <SectionCard title="By platform" subtitle="“—” means the platform does not provide that metric; it is never counted as zero.">
        <DataTable columns={platformColumns} rows={data.byPlatform} rowKey={(r) => r.platform} caption="Metrics by platform" />
      </SectionCard>

      <SearchConsoleStrip />

      {data.byChannel.length ? (
        <SectionCard title="By page" subtitle="Every connected page on its own. Select a page to see its trend, posts and followers.">
          <DataTable columns={channelColumns} rows={data.byChannel} rowKey={(r) => r.channelId} caption="Metrics by page" />
        </SectionCard>
      ) : null}
    </div>
  );
}

type SearchPayload = { totals: { clicks: number; impressions: number; position: number }; previous: { clicks: number; impressions: number; position: number } | null; haveDays: number; needDays: number; previousHaveDays: number; previousNeedDays: number };

/** Google Search Console totals for the selected period, when any have been imported. */
function SearchConsoleStrip() {
  const { data } = useRangeFetch<SearchPayload>("/api/search-console");
  if (!data || !data.haveDays) return null;
  const comparable = data.previous && data.previousHaveDays >= data.previousNeedDays * 0.95;
  const d = (cur: number, prev: number | undefined) => (comparable && prev ? deltaPct(cur, prev) : undefined);
  return (
    <SectionCard title="Search Console" subtitle={`Google search results for your website${data.haveDays < data.needDays ? ` · ${data.haveDays} of ${data.needDays} days imported` : ""}`}>
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard index={0} label="Search clicks" value={data.totals.clicks} compact delta={d(data.totals.clicks, data.previous?.clicks)} reason="no_data" />
        <MetricCard index={1} label="Search impressions" value={data.totals.impressions} compact delta={d(data.totals.impressions, data.previous?.impressions)} reason="no_data" />
        <MetricCard index={2} label="Average position" value={data.totals.position} lowerIsBetter delta={d(data.totals.position, data.previous?.position)} reason="no_data" />
      </div>
      <p className="mt-3 text-sm"><Link href="/search-console" className="text-teal-600 underline-offset-2 hover:underline">Open Search Console details →</Link></p>
    </SectionCard>
  );
}
