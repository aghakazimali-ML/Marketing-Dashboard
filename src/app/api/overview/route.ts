import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { Platform } from "@/generated/prisma/client";
import { resolveRequestRange } from "@/lib/metrics/request";
import { previousRange } from "@/lib/metrics/periods";
import {
  getChannelMetricsForRange,
  getPostsForRange,
  getSeries,
  getWebsiteMetrics,
  rangeDays,
  leaderBy,
  type SeriesGrain,
} from "@/lib/metrics/queries";
import { prisma } from "@/lib/db";
import { ratioPct } from "@/lib/metrics/aggregate";
import { deltaPct, totalFor } from "@/lib/metrics/totals";
import { lastSuccessfulSync } from "@/lib/sync";

const SOCIAL: Platform[] = [Platform.LINKEDIN, Platform.FACEBOOK, Platform.INSTAGRAM, Platform.YOUTUBE];

export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;

  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const { range } = await resolveRequestRange(sp);
  const prev = previousRange(range);
  const grain: SeriesGrain = sp.grain === "week" || sp.grain === "month" ? sp.grain : "day";
  const seriesPlatforms =
    sp.platform && SOCIAL.includes(sp.platform.toUpperCase() as Platform)
      ? [sp.platform.toUpperCase() as Platform]
      : SOCIAL;

  const [social, prevSocial, website, prevWebsite, posts, series, channelCount, last] = await Promise.all([
    getChannelMetricsForRange(SOCIAL, range),
    getChannelMetricsForRange(SOCIAL, prev),
    getWebsiteMetrics(range),
    getWebsiteMetrics(prev),
    getPostsForRange(range),
    getSeries(seriesPlatforms, range, grain),
    prisma.channel.count({ where: { isActive: true } }),
    lastSuccessfulSync(),
  ]);

  // Followers are a lifetime figure: the latest count each page has, whatever dates are chosen. The other numbers follow the range.
  const latest = await prisma.channelDailyMetric.findMany({
    where: { followers: { not: null }, channel: { platform: { in: SOCIAL }, isActive: true } },
    orderBy: { date: "desc" },
    distinct: ["channelId"],
    select: { followers: true, channel: { select: { platform: true } } },
  });
  const lifetime = (p?: Platform) => {
    const rows = latest.filter((r) => !p || r.channel.platform === p);
    return rows.length ? rows.reduce((sum, r) => sum + (r.followers ?? 0), 0) : null;
  };

  const byPlatform = SOCIAL.map((p) => {
    const rows = social.filter((r) => r.platform === p);
    const impressions = totalFor(rows, "impressions").value;
    const engagement = totalFor(rows, "engagement").value;
    const reach = totalFor(rows, "reach").value;
    return {
      platform: p,
      connected: rows.length > 0,
      followers: lifetime(p),
      newFollowers: totalFor(rows, "newFollowers").value,
      impressions,
      engagement,
      clicks: totalFor(rows, "clicks").value,
      reach,
      engagementRate: p === "INSTAGRAM" ? ratioPct(engagement, reach) : ratioPct(engagement, impressions),
    };
  });

  // A comparison against a period that is mostly empty (for example the year before the first import) is misleading, so hide it.
  const prevDays = rangeDays(prev);
  const needPrev = Math.round((prevDays.endDay.getTime() - prevDays.startDay.getTime()) / 86_400_000) + 1;
  const havePrev = (await prisma.channelDailyMetric.findMany({ where: { date: { gte: prevDays.startDay, lte: prevDays.endDay }, channel: { platform: { in: SOCIAL }, isActive: true } }, select: { date: true }, distinct: ["date"] })).length;
  const prevComparable = havePrev >= needPrev * 0.95;
  const keys = ["followers", "impressions", "reach", "engagement", "clicks", "newFollowers"] as const;
  const totals = Object.fromEntries(
    keys.map((k) => {
      const cur = totalFor(social, k);
      const before = totalFor(prevSocial, k);
      if (k === "followers") return [k, { value: lifetime(), platforms: [...new Set(latest.map((r) => r.channel.platform))], delta: null }];
      return [k, { ...cur, delta: prevComparable ? deltaPct(cur.value, before.value) : null }];
    })
  );
  const impTotal = totalFor(social, "impressions");
  const engTotal = totalFor(social, "engagement");
  // Engagement rate only compares platforms that report both numbers.
  const both = social.filter((r) => r.impressions !== null && r.engagement !== null && r.platform !== "INSTAGRAM");
  const rate = ratioPct(totalFor(both, "engagement").value, totalFor(both, "impressions").value);
  const prevBoth = prevSocial.filter((r) => r.impressions !== null && r.engagement !== null && r.platform !== "INSTAGRAM");
  const prevRate = ratioPct(totalFor(prevBoth, "engagement").value, totalFor(prevBoth, "impressions").value);

  const linkedin = social.filter((r) => r.platform === Platform.LINKEDIN);
  const bestPlatform = leaderBy(byPlatform, (p) => p.engagementRate);
  const topPost = posts
    .filter((p) => p.engagement !== null)
    .sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0))[0];

  return NextResponse.json({
    range: { label: range.label, start: range.start.toISOString(), end: range.end.toISOString() },
    hasChannels: channelCount > 0,
    lastSuccessAt: last?.finishedAt ?? null,
    totals: {
      ...totals,
      engagementRate: { value: rate, platforms: [...new Set(both.map((r) => r.platform))], delta: prevComparable ? deltaPct(rate, prevRate) : null },
      websiteUsers: { value: website.users, platforms: website.connected ? ["WEBSITE"] : [], delta: prevWebsite ? deltaPct(website.users, prevWebsite.users) : undefined },
      websiteSessions: { value: website.sessions, platforms: website.connected ? ["WEBSITE"] : [], delta: prevWebsite ? deltaPct(website.sessions, prevWebsite.sessions) : undefined },
    },
    impressionsPlatforms: impTotal.platforms,
    engagementPlatforms: engTotal.platforms,
    websiteConnected: website.connected,
    byPlatform,
    byChannel: social.map((r) => ({ channelId: r.channelId, name: r.name, platform: r.platform, impressions: r.impressions, engagement: r.engagement, clicks: r.clicks, newFollowers: r.newFollowers, engagementRate: r.engagementRate, postCount: r.postCount })),
    bestPlatform: bestPlatform ? { platform: bestPlatform.platform, engagementRate: bestPlatform.engagementRate } : null,
    bestLinkedIn: (() => {
      const l = leaderBy(linkedin, (r) => r.engagementRate);
      return l ? { name: l.name, engagementRate: l.engagementRate, impressions: l.impressions } : null;
    })(),
    topPost: topPost
      ? { title: topPost.title, platform: topPost.platform, channelName: topPost.channelName, engagement: topPost.engagement, publishedAt: topPost.publishedAt }
      : null,
    series,
    grain,
  });
}
