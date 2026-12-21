"use client";

import { AppShell } from "@/components/layout/app-shell";
import { YoutubePeriodReport } from "@/components/youtube/period-report";
import { PlatformAnalytics } from "@/components/platform/platform-analytics";

export default function YouTubePage() {
  return (
    <AppShell
      title="YouTube Analytics"
      subtitle="Performance across connected YouTube channels"
    >
      <PlatformAnalytics
        platform="YOUTUBE"
        title="YouTube"
        subtitle="Subscribers, views, watch time, and top videos"
        extraMetrics="youtube"
      />
      <div className="mt-6"><YoutubePeriodReport /></div>
    </AppShell>
  );
}
