"use client";

import { AppShell } from "@/components/layout/app-shell";
import { YoutubeBreakdown } from "@/components/youtube/breakdown";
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
      <div className="mt-6 space-y-6"><YoutubeBreakdown /><YoutubePeriodReport /></div>
    </AppShell>
  );
}
