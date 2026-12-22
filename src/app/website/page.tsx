"use client";

import { AppShell } from "@/components/layout/app-shell";
import { MetricCard } from "@/components/ui/metric-card";
import { SectionCard } from "@/components/ui/section-card";
import { SimpleBarChart } from "@/components/ui/charts";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/states";
import { ErrorState, LoadingState, useRangeFetch } from "@/components/hooks/use-range-fetch";
import { useAuth } from "@/components/providers/auth-provider";
import { PeriodStats } from "@/components/website/period-stats";
import { formatMetric } from "@/lib/metrics/format";
import { deltaPct } from "@/lib/metrics/totals";
import type { WebsiteMetrics } from "@/lib/metrics/queries";

type WebsitePayload = { website: { current: WebsiteMetrics; previous: WebsiteMetrics | null }; shownRange?: { from: string; to: string } | null };

export default function WebsitePage() {
  return (
    <AppShell title="Website (GA4)" subtitle="Traffic, sources, landing pages, and key events">
      <WebsiteContent />
    </AppShell>
  );
}

function WebsiteContent() {
  const user = useAuth();
  const { data, loading, error, retry } = useRangeFetch<WebsitePayload>("/api/platform", { platform: "WEBSITE" });
  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={retry} />;

  const w = data.website.current;
  const prev = data.website.previous;
  if (!w.connected) {
    return (
      <EmptyState
        title="Add your website"
        body="Add your website as a page, then add its numbers or upload a Google Analytics file."
        action={user?.role === "ADMIN" ? { label: "Add data", href: "/data" } : undefined}
      />
    );
  }

  const d = (k: "users" | "sessions" | "newUsers" | "bounceRate" | "avgSessionDurationSec" | "conversions") =>
    prev ? deltaPct(w[k], prev[k]) : undefined;
  const reason = "no_data" as const;

  const sourceCols: Column<WebsiteMetrics["trafficSources"][number]>[] = [
    { key: "source", header: "Source", render: (r) => <span className="font-medium">{r.source}</span> },
    { key: "users", header: w.pagesAreViews ? "Users (est.)" : "Users", align: "right", sortable: true, sortValue: (r) => r.users, render: (r) => formatMetric(r.users) },
    { key: "sessions", header: "Sessions", align: "right", sortable: true, sortValue: (r) => r.sessions, render: (r) => formatMetric(r.sessions) },
  ];
  const pageCols: Column<WebsiteMetrics["topLandingPages"][number]>[] = [
    { key: "page", header: w.pagesAreViews ? "Page" : "Landing page", render: (r) => <span className="font-mono text-xs">{r.page}</span> },
    { key: "sessions", header: w.pagesAreViews ? "Views" : "Sessions", align: "right", sortable: true, sortValue: (r) => r.sessions, render: (r) => formatMetric(r.sessions) },
    { key: "bounce", header: w.pagesAreViews ? "Bounce rate (est.)" : "Bounce rate", align: "right", sortable: true, sortValue: (r) => r.bounceRate, render: (r) => formatMetric(r.bounceRate, "percent") },
  ];

  return (
    <div className="space-y-6">
      {data.shownRange ? (
        <p role="status" className="rounded-2xl border border-line bg-sand-50 px-4 py-3 text-sm text-muted">
          Website data is stored from {data.shownRange.from} to {data.shownRange.to}, so that is the period shown below.
        </p>
      ) : null}
      <section aria-label="Website key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard featured index={0} label="Users" value={w.users} compact delta={d("users")} reason={reason} info="Source: GA4 activeUsers, summed over days (a person visiting on several days counts once per day)." />
        <MetricCard index={1} label="Sessions" value={w.sessions} compact delta={d("sessions")} reason={reason} info="Source: GA4 sessions." />
        <MetricCard index={2} label="New Users" value={w.newUsers} compact delta={d("newUsers")} reason={reason} info="Source: GA4 newUsers." />
        <MetricCard index={3} label="Bounce Rate" value={w.bounceRate} format="percent" delta={d("bounceRate")} reason={reason} info="Source: GA4 bounceRate. Weighted by sessions across days." />
        <MetricCard index={4} label="Avg Session Duration" value={w.avgSessionDurationSec} format="duration" delta={d("avgSessionDurationSec")} reason={reason} info="Source: GA4 averageSessionDuration. Weighted by sessions. With period-only reports this is the average engagement time per session." />
        <MetricCard index={5} label="Key Events" value={w.conversions} delta={d("conversions")} reason={reason} info="Source: GA4 keyEvents (formerly “conversions”)." />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Traffic sources" subtitle="Default channel group of each session">
          {w.trafficSources.length ? (
            <>
              <SimpleBarChart data={w.trafficSources.map((s) => ({ ...s }))} xKey="source" bars={[{ key: "sessions", color: "var(--chart-1)", name: "Sessions" }]} />
              <div className="mt-4">
                <DataTable columns={sourceCols} rows={w.trafficSources} rowKey={(r) => r.source} caption="Traffic sources" />
              </div>
            </>
          ) : (
            <EmptyState title="No traffic source data" body="Add a traffic-sources report on the Add data page (Google Analytics tab)." />
          )}
        </SectionCard>
        <SectionCard title={w.pagesAreViews ? "Top pages" : "Top landing pages"} subtitle={w.pagesAreViews ? "Most viewed pages in this period" : "Entry points and bounce rate"}>
          {w.topLandingPages.length ? (
            <DataTable columns={pageCols} rows={w.topLandingPages} rowKey={(r) => r.page} caption="Top landing pages" />
          ) : (
            <EmptyState title="No landing page data" body="Add a pages report on the Add data page (Google Analytics tab)." />
          )}
        </SectionCard>
      </div>
      <PeriodStats />
    </div>
  );
}
