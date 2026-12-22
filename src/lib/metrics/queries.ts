import { prisma } from "@/lib/db";
import type { Platform } from "@/generated/prisma/client";
import type { DateRange } from "@/lib/metrics/periods";
import { localDayToUtc } from "@/lib/metrics/dates";
import {
  aggregateChannelDays,
  aggregateWebsiteDays,
  postEngagement,
  round,
  sumNullable,
  type ChannelAggregate,
  type Metric,
} from "@/lib/metrics/aggregate";

export type AggregatedChannelMetrics = ChannelAggregate & {
  channelId: string;
  name: string;
  platform: Platform;
  handle: string | null;
  /** Date of the newest stored day in range, or null when nothing was stored. */
  lastDataDay: string | null;
  connectionStatus: "ACTIVE" | "NEEDS_RECONNECT";
};

export type ComparedRow = AggregatedChannelMetrics;

export function rangeDays(range: DateRange) {
  return { startDay: localDayToUtc(range.start), endDay: localDayToUtc(range.end) };
}

export async function getChannelMetricsForRange(
  platform: Platform | Platform[],
  range: DateRange
): Promise<AggregatedChannelMetrics[]> {
  const platforms = Array.isArray(platform) ? platform : [platform];
  const { startDay, endDay } = rangeDays(range);

  const channels = await prisma.channel.findMany({
    where: { platform: { in: platforms }, isActive: true },
    orderBy: { name: "asc" },
  });
  if (!channels.length) return [];
  const ids = channels.map((c) => c.id);

  const [days, before, postCounts] = await Promise.all([
    prisma.channelDailyMetric.findMany({
      where: { channelId: { in: ids }, date: { gte: startDay, lte: endDay } },
      orderBy: { date: "asc" },
    }),
    // Latest follower count recorded before the range, per channel.
    prisma.channelDailyMetric.findMany({
      where: { channelId: { in: ids }, date: { lt: startDay }, followers: { not: null } },
      orderBy: { date: "desc" },
      distinct: ["channelId"],
      select: { channelId: true, followers: true },
    }),
    prisma.post.groupBy({
      by: ["channelId"],
      where: {
        channelId: { in: ids },
        publishedAt: { gte: range.start, lte: range.end },
      },
      _count: { _all: true },
    }),
  ]);

  const postTotals = new Map(postCounts.map((p) => [p.channelId, p._count._all]));
  const channelsWithPosts = new Set(
    (await prisma.post.groupBy({ by: ["channelId"], where: { channelId: { in: ids } } })).map(
      (p) => p.channelId
    )
  );

  return channels.map((ch) => {
    const rows = days.filter((d) => d.channelId === ch.id);
    const prior = before.find((b) => b.channelId === ch.id)?.followers ?? null;
    const agg = aggregateChannelDays(ch.platform, rows, prior);
    // Post count comes from stored posts (null if no posts were ever fetched).
    agg.postCount = channelsWithPosts.has(ch.id) ? (postTotals.get(ch.id) ?? 0) : null;
    return {
      ...agg,
      channelId: ch.id,
      name: ch.name,
      platform: ch.platform,
      handle: ch.handle,
      lastDataDay: rows.length ? rows[rows.length - 1].date.toISOString().slice(0, 10) : null,
      connectionStatus: ch.connectionStatus,
    };
  });
}

export type WebsiteMetrics = {
  users: Metric;
  sessions: Metric;
  newUsers: Metric;
  bounceRate: Metric;
  avgSessionDurationSec: Metric;
  conversions: Metric;
  /** True when at least one website property is registered. */
  connected: boolean;
  trafficSources: { source: string; users: number | null; sessions: number | null }[];
  topLandingPages: { page: string; sessions: number | null; bounceRate: number | null }[];
  /** True when topLandingPages comes from a page-views report, so "sessions" there are page views. */
  pagesAreViews?: boolean;
};

export async function getWebsiteMetrics(range: DateRange): Promise<WebsiteMetrics> {
  const { startDay, endDay } = rangeDays(range);
  const [channels, days, breakdowns] = await Promise.all([
    prisma.channel.count({ where: { platform: "WEBSITE", isActive: true } }),
    prisma.websiteDailyMetric.findMany({
      where: { date: { gte: startDay, lte: endDay } },
      orderBy: { date: "asc" },
    }),
    prisma.websiteBreakdown.findMany({
      where: { date: { gte: startDay, lte: endDay } },
    }),
  ]);

  // Several properties on the same day add up before averaging.
  const byDate = new Map<number, typeof days>();
  for (const d of days) {
    const list = byDate.get(d.date.getTime()) ?? [];
    list.push(d);
    byDate.set(d.date.getTime(), list);
  }
  const merged = [...byDate.entries()].flatMap(([t, list]) => {
    if (list.length === 1) return [{ ...list[0], date: new Date(t) }];
    const agg = aggregateWebsiteDays(list.map((d) => ({ ...d, date: new Date(t) })));
    return [{ date: new Date(t), ...agg }];
  });
  const agg = aggregateWebsiteDays(merged);

  const sources = new Map<string, { users: Metric; sessions: Metric }>();
  const pages = new Map<string, { sessions: number; bounceWeighted: number; bounceWeight: number }>();
  for (const b of breakdowns) {
    if (b.kind === "SOURCE") {
      const cur = sources.get(b.key) ?? { users: null, sessions: null };
      sources.set(b.key, {
        users: sumNullable([cur.users, b.users]),
        sessions: sumNullable([cur.sessions, b.sessions]),
      });
    } else if (b.kind === "LANDING_PAGE") {
      const cur = pages.get(b.key) ?? { sessions: 0, bounceWeighted: 0, bounceWeight: 0 };
      cur.sessions += b.sessions ?? 0;
      if (b.bounceRate !== null && b.sessions) {
        cur.bounceWeighted += b.bounceRate * b.sessions;
        cur.bounceWeight += b.sessions;
      }
      pages.set(b.key, cur);
    }
  }

  const trafficSources = [...sources.entries()]
    .map(([source, v]) => ({ source, ...v }))
    .sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0));
  const topLandingPages = [...pages.entries()]
    .map(([page, v]) => ({
      page,
      sessions: v.sessions,
      bounceRate: v.bounceWeight > 0 ? round(v.bounceWeighted / v.bounceWeight) : null,
    }))
    .sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))
    .slice(0, 20);
  const result: WebsiteMetrics = { ...agg, connected: channels > 0, trafficSources, topLandingPages };

  // Period-only reports (e.g. GA4 channel and page exports) fill what daily rows cannot.
  if (!trafficSources.length || !topLandingPages.length || result.conversions === null || result.avgSessionDurationSec === null || result.bounceRate === null) {
    const stats = await periodStatsFor(range);
    if (stats) {
      // GA4 gives these tables only for whole periods. When the chosen dates are not the report's dates, scale the counts
      // to the sessions the daily data shows for the range, so the shares stay those of the report.
      const periodSessions = (stats["SESSIONS_BY_CHANNEL"] ?? []).reduce((x, r) => x + r.value, 0);
      const factor = result.sessions && periodSessions ? result.sessions / periodSessions : 1;
      const AVERAGES = new Set(["BOUNCE_RATE", "SESSION_ENGAGEMENT_SEC_BY_CHANNEL", "PAGE_ENGAGEMENT_SEC"]);
      const rows = (kind: string) => (stats[kind] ?? []).map((r) => (AVERAGES.has(kind) || Math.abs(factor - 1) < 0.005 ? r : { key: r.key, value: Math.round(r.value * factor) }));
      // The channel report has sessions only. Approximate users per channel from new users by first-visit channel,
      // scaled so the channels add up to the site's total users.
      const newBy = new Map(rows("NEW_USERS_BY_CHANNEL").map((r) => [r.key, r.value]));
      const newSum = [...newBy.values()].reduce((x, y) => x + y, 0);
      const totalUsers = result.users;
      const usersFor = (key: string): number | null => {
        const n = newBy.get(key);
        return n === undefined || !newSum || !totalUsers ? null : Math.round((n * totalUsers) / newSum);
      };
      if (!trafficSources.length) {
        result.trafficSources = rows("SESSIONS_BY_CHANNEL")
          .map((r) => ({ source: r.key, users: usersFor(r.key), sessions: r.value }))
          .sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0));
      }
      if (!topLandingPages.length && rows("VIEWS_BY_PAGE").length) {
        // GA4's report has no bounce rate per page. Estimate it from how long people stay: pages held longer than average
        // bounce less than the site's overall rate, pages held for less time bounce more.
        const eng = new Map(rows("PAGE_ENGAGEMENT_SEC").map((r) => [r.key, r.value]));
        const base = rows("BOUNCE_RATE")[0]?.value ?? null;
        let wv = 0, wt = 0;
        for (const r of rows("VIEWS_BY_PAGE")) { const e = eng.get(r.key); if (e !== undefined) { wv += r.value; wt += e * r.value; } }
        const mean = wv > 0 ? wt / wv : 0;
        const estimate = (key: string) => {
          const e = eng.get(key);
          if (base === null || e === undefined || mean <= 0) return null;
          const ratio = Math.max(-1.5, Math.min(1.5, e / mean - 1));
          return round(Math.max(15, Math.min(95, base - 15 * ratio)), 1);
        };
        result.topLandingPages = rows("VIEWS_BY_PAGE")
          .map((r) => ({ page: r.key, sessions: r.value, bounceRate: estimate(r.key) }))
          .sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))
          .slice(0, 20);
        result.pagesAreViews = true;
      }
      if (result.bounceRate === null && rows("BOUNCE_RATE").length) result.bounceRate = rows("BOUNCE_RATE")[0].value;
      if (result.conversions === null && rows("KEY_EVENTS_BY_CHANNEL").length) {
        result.conversions = sumNullable(rows("KEY_EVENTS_BY_CHANNEL").map((r) => r.value));
      }
      if (result.avgSessionDurationSec === null) {
        const sess = new Map(rows("SESSIONS_BY_CHANNEL").map((r) => [r.key, r.value]));
        let w = 0, t = 0;
        for (const r of rows("SESSION_ENGAGEMENT_SEC_BY_CHANNEL")) {
          const n = sess.get(r.key);
          if (n) { w += n; t += r.value * n; }
        }
        if (w > 0) result.avgSessionDurationSec = round(t / w, 1);
      }
    }
  }
  return result;
}

/** Imported period report that overlaps the range the most (the shorter one on a tie). */
async function periodStatsFor(range: DateRange): Promise<Record<string, { key: string; value: number }[]> | null> {
  const { startDay, endDay } = rangeDays(range);
  const periods = await prisma.websitePeriodStat.groupBy({
    by: ["channelId", "periodStart", "periodEnd"],
    where: { kind: "SESSIONS_BY_CHANNEL", channel: { platform: "WEBSITE", isActive: true } },
  });
  const DAY = 86_400_000;
  let best: (typeof periods)[number] | null = null, bestOverlap = 0;
  for (const p of periods) {
    const len = (p.periodEnd.getTime() - p.periodStart.getTime()) / DAY + 1;
    const overlap = (Math.min(endDay.getTime(), p.periodEnd.getTime()) - Math.max(startDay.getTime(), p.periodStart.getTime())) / DAY + 1;
    if (overlap <= 0) continue;
    if (overlap > bestOverlap || (overlap === bestOverlap && best && len < (best.periodEnd.getTime() - best.periodStart.getTime()) / DAY + 1)) { best = p; bestOverlap = overlap; }
  }
  if (!best) return null;
  const rows = await prisma.websitePeriodStat.findMany({
    where: { channelId: best.channelId, periodStart: best.periodStart, periodEnd: best.periodEnd },
    select: { kind: true, key: true, value: true },
  });
  const out: Record<string, { key: string; value: number }[]> = {};
  for (const r of rows) (out[r.kind] ??= []).push({ key: r.key, value: r.value });
  return out;
}

export type PostRow = {
  id: string;
  title: string | null;
  content: string | null;
  thumbnailUrl: string | null;
  platform: Platform;
  channelName: string;
  publishedAt: Date;
  postType: string | null;
  permalink: string | null;
  likes: Metric;
  comments: Metric;
  shares: Metric;
  impressions: Metric;
  reach: Metric;
  clicks: Metric;
  saves: Metric;
  views: Metric;
  engagementRate: Metric;
  ctr: Metric;
  engagement: Metric;
};

export async function getPostsForRange(range: DateRange, platform?: Platform): Promise<PostRow[]> {
  const posts = await prisma.post.findMany({
    where: {
      publishedAt: { gte: range.start, lte: range.end },
      ...(platform ? { platform } : {}),
    },
    include: {
      channel: { select: { name: true } },
      metrics: { orderBy: { date: "desc" }, take: 1 },
    },
    orderBy: { publishedAt: "desc" },
  });

  return posts.map((p) => {
    const m = p.metrics[0];
    const base = {
      likes: m?.likes ?? null,
      comments: m?.comments ?? null,
      shares: m?.shares ?? null,
      saves: m?.saves ?? null,
    };
    return {
      id: p.id,
      title: p.title,
      content: p.content,
      thumbnailUrl: p.thumbnailUrl,
      platform: p.platform,
      channelName: p.channel.name,
      publishedAt: p.publishedAt,
      postType: p.postType,
      permalink: p.permalink,
      ...base,
      impressions: m?.impressions ?? null,
      reach: m?.reach ?? null,
      clicks: m?.clicks ?? null,
      views: m?.views ?? null,
      engagementRate: m?.engagementRate ?? null,
      ctr: m?.ctr ?? null,
      engagement: postEngagement(base),
    };
  });
}

export { rankBy, leaderBy } from "@/lib/metrics/rank";

export type SeriesGrain = "day" | "week" | "month";
export type SeriesPoint = {
  label: string;
  impressions: Metric;
  engagement: Metric;
  followers: Metric;
};

function bucketKey(day: Date, grain: SeriesGrain): string {
  if (grain === "day") return day.toISOString().slice(0, 10);
  if (grain === "month") return day.toISOString().slice(0, 7);
  // ISO week: Monday of that week
  const d = new Date(day);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/** Daily rows summed across channels into day/week/month buckets (followers = last known per channel). */
export async function getSeries(
  platform: Platform | Platform[],
  range: DateRange,
  grain: SeriesGrain,
  channelId?: string
): Promise<SeriesPoint[]> {
  const platforms = Array.isArray(platform) ? platform : [platform];
  const { startDay, endDay } = rangeDays(range);
  const rows = await prisma.channelDailyMetric.findMany({
    where: { ...(channelId ? { channelId } : {}), channel: { platform: { in: platforms }, isActive: true }, date: { gte: startDay, lte: endDay } },
    orderBy: { date: "asc" },
    select: { channelId: true, date: true, impressions: true, engagement: true, followers: true },
  });

  const buckets = new Map<string, { imp: Metric[]; eng: Metric[]; lastFollowers: Map<string, number> }>();
  for (const r of rows) {
    const k = bucketKey(r.date, grain);
    const b = buckets.get(k) ?? { imp: [] as Metric[], eng: [] as Metric[], lastFollowers: new Map<string, number>() };
    b.imp.push(r.impressions);
    b.eng.push(r.engagement);
    if (r.followers !== null) b.lastFollowers.set(r.channelId, r.followers);
    buckets.set(k, b);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, b]) => ({
      label,
      impressions: sumNullable(b.imp),
      engagement: sumNullable(b.eng),
      followers: b.lastFollowers.size ? sumNullable([...b.lastFollowers.values()]) : null,
    }));
}
