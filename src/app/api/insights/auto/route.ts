import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/authorization";
import { resolveRequestRange } from "@/lib/metrics/request";
import { rangeDays, getPostsForRange, getWebsiteMetrics } from "@/lib/metrics/queries";
import { buildInsights } from "@/lib/insights/engine";

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;

  const { range } = await resolveRequestRange(Object.fromEntries(req.nextUrl.searchParams));
  const { startDay, endDay } = rangeDays(range);
  // Look 60 days before the range so "last 30 vs the 30 before" works on short ranges.
  const from = new Date(startDay.getTime() - 60 * 86_400_000);

  const channels = await prisma.channel.findMany({
    where: { platform: { in: ["LINKEDIN", "FACEBOOK", "INSTAGRAM", "YOUTUBE"] }, isActive: true },
    orderBy: { name: "asc" },
  });
  const [metrics, posts, websiteDays, website] = await Promise.all([
    prisma.channelDailyMetric.findMany({
      where: { channelId: { in: channels.map((c) => c.id) }, date: { gte: from, lte: endDay } },
      select: { channelId: true, date: true, followers: true, newFollowers: true, impressions: true, videoViews: true, engagement: true },
    }),
    getPostsForRange(range),
    prisma.websiteDailyMetric.findMany({ where: { date: { gte: from, lte: endDay } }, select: { date: true, users: true } }),
    getWebsiteMetrics(range),
  ]);

  const report = buildInsights(
    channels.map((c) => ({
      id: c.id, name: c.name, platform: c.platform,
      days: metrics.filter((m) => m.channelId === c.id).map((m) => ({ followers: m.followers, newFollowers: m.newFollowers, engagement: m.engagement, impressions: m.impressions ?? m.videoViews, date: day(m.date) })),
    })),
    posts.map((p) => ({
      title: p.title, platform: p.platform, channelName: p.channelName,
      views: p.views, impressions: p.impressions, engagement: p.engagement, publishedAt: day(p.publishedAt),
    })),
    { days: websiteDays.map((d) => ({ date: day(d.date), users: d.users })), trafficSources: website.trafficSources.map((s) => ({ source: s.source, sessions: s.sessions })) },
    range.label,
    day(startDay)
  );
  return NextResponse.json({ ...report, period: range.label, generatedAt: new Date().toISOString() });
}
