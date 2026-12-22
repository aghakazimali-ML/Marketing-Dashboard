import { prisma } from "@/lib/db";
import { ManualError } from "@/lib/manual/service";
import { YT_KINDS, type ParsedYoutube } from "@/lib/youtube/parse";

export type YoutubeSummary = {
  channel: { id: string | null; name: string; created: boolean };
  files: ParsedYoutube["files"];
  periodStart: string;
  periodEnd: string;
  days: number;
  videos: number;
  totalViews: number;
  dailyMetrics: string[];
  breakdownRows: number;
  replacesDays: number;
  keptDays: number;
  warnings: string[];
  written: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export async function importYoutube(parsed: ParsedYoutube, target: { channelId?: string; newName?: string }, dryRun: boolean): Promise<YoutubeSummary> {
  let channel: YoutubeSummary["channel"];
  if (target.channelId) {
    const ch = await prisma.channel.findUnique({ where: { id: target.channelId }, select: { id: true, name: true, platform: true } });
    if (!ch) throw new ManualError("That channel no longer exists.");
    if (ch.platform !== "YOUTUBE") throw new ManualError("Choose a YouTube channel.");
    channel = { id: ch.id, name: ch.name, created: false };
  } else {
    const name = (target.newName ?? "").trim();
    if (!name) throw new ManualError("Choose a YouTube channel, or enter a name to create one.");
    if (name.length > 120) throw new ManualError("The channel name is too long.");
    const existing = await prisma.channel.findFirst({ where: { platform: "YOUTUBE", name }, select: { id: true } });
    channel = { id: existing?.id ?? null, name, created: !existing };
  }
  const { days, videos, periodStart, periodEnd } = parsed;
  let replacesDays = 0;
  let keptDays = 0;
  if (channel.id && days.length) {
    const ex = await prisma.channelDailyMetric.findMany({ where: { channelId: channel.id, date: { in: days.map((d) => d.date) } }, select: { source: true } });
    replacesDays = ex.filter((e) => e.source === "import").length;
    keptDays = ex.length - replacesDays;
  }
  const summary: YoutubeSummary = {
    channel, files: parsed.files, periodStart: iso(periodStart), periodEnd: iso(periodEnd), days: days.length, videos: videos.length,
    totalViews: days.reduce((s, d) => s + (d.videoViews ?? 0), 0), dailyMetrics: parsed.dailyMetrics, breakdownRows: parsed.breakdown.length, replacesDays, keptDays, warnings: [...parsed.warnings], written: false,
  };
  if (keptDays) summary.warnings.unshift(`${keptDays} of these days already have fetched or hand-entered numbers; those days keep them.`);
  if (dryRun) return summary;

  await prisma.$transaction(
    async (tx) => {
      let channelId = channel.id;
      if (!channelId) {
        channelId = (await tx.channel.create({ data: { platform: "YOUTUBE", name: channel.name, isActive: true, notes: "youtube-import" }, select: { id: true } })).id;
        summary.channel = { id: channelId, name: channel.name, created: true };
      }
      for (let i = 0; i < days.length; i += CHUNK) {
        const p = days.slice(i, i + CHUNK);
        const col = <K extends keyof (typeof p)[number]>(k: K) => p.map((x) => (x[k] as number | undefined) ?? null);
        await tx.$executeRaw`
          INSERT INTO "ChannelDailyMetric" ("id", "channelId", "date", "videoViews", "watchTimeMin", "newFollowers", "likes", "comments", "shares", "avgViewDurSec", "impressions", "source", "fetchedAt")
          SELECT gen_random_uuid()::text, ${channelId}, t.d, t.vv, t.wt, t.nf, t.li, t.co, t.sh, t.av, t.im, 'import', now()
          FROM unnest(${p.map((x) => x.date)}::timestamp[], ${col("videoViews")}::int[], ${col("watchTimeMin")}::float8[], ${col("newFollowers")}::int[], ${col("likes")}::int[],
            ${col("comments")}::int[], ${col("shares")}::int[], ${col("avgViewDurSec")}::float8[], ${col("impressions")}::int[]) AS t(d, vv, wt, nf, li, co, sh, av, im)
          ON CONFLICT ("channelId", "date") DO UPDATE SET
            "videoViews" = COALESCE(EXCLUDED."videoViews", "ChannelDailyMetric"."videoViews"),
            "watchTimeMin" = COALESCE(EXCLUDED."watchTimeMin", "ChannelDailyMetric"."watchTimeMin"),
            "newFollowers" = COALESCE(EXCLUDED."newFollowers", "ChannelDailyMetric"."newFollowers"),
            "likes" = COALESCE(EXCLUDED."likes", "ChannelDailyMetric"."likes"),
            "comments" = COALESCE(EXCLUDED."comments", "ChannelDailyMetric"."comments"),
            "shares" = COALESCE(EXCLUDED."shares", "ChannelDailyMetric"."shares"),
            "avgViewDurSec" = COALESCE(EXCLUDED."avgViewDurSec", "ChannelDailyMetric"."avgViewDurSec"),
            "impressions" = COALESCE(EXCLUDED."impressions", "ChannelDailyMetric"."impressions"),
            "fetchedAt" = now()
          WHERE "ChannelDailyMetric"."source" = 'import'`;
      }
      for (const dim of ["SOURCE", "COUNTRY"] as const) {
        const rows = parsed.breakdown.filter((b) => b.dimension === dim);
        if (!rows.length) continue;
        await tx.channelDailyBreakdown.deleteMany({ where: { channelId, dimension: dim, date: { gte: periodStart, lte: periodEnd }, source: "import" } });
        for (let i = 0; i < rows.length; i += 2000) await tx.channelDailyBreakdown.createMany({ data: rows.slice(i, i + 2000).map((r) => ({ channelId: channelId!, dimension: dim, date: r.date, key: r.key, value: r.value })), skipDuplicates: true });
      }
      for (let i = 0; i < videos.length; i += CHUNK) {
        const part = videos.slice(i, i + CHUNK);
        await tx.post.createMany({ skipDuplicates: true, data: part.map((v) => ({ channelId: channelId!, platform: "YOUTUBE" as const, externalId: v.externalId, title: v.title, permalink: `https://www.youtube.com/watch?v=${v.externalId}`, publishedAt: v.publishedAt, postType: "video" })) });
        const ids = await tx.post.findMany({ where: { channelId, externalId: { in: part.map((v) => v.externalId) } }, select: { id: true, externalId: true } });
        const byExt = new Map(ids.map((x) => [x.externalId, x.id]));
        // A newer export of the same videos replaces the earlier snapshot; two snapshots would count every view twice.
        await tx.postMetrics.deleteMany({ where: { postId: { in: ids.map((x) => x.id) } } });
        await tx.postMetrics.createMany({
          data: part.flatMap((v) => {
            const postId = byExt.get(v.externalId);
            return postId ? [{ postId, date: periodEnd, views: v.views, impressions: v.impressions, likes: v.likes, comments: v.comments, shares: v.shares, ctr: v.ctr, engagementRate: v.engagementRate }] : [];
          }),
        });
      }
      for (const kind of YT_KINDS) {
        const rows = parsed.stats[kind];
        if (!rows) continue;
        await tx.websitePeriodStat.deleteMany({ where: { channelId, kind, periodStart, periodEnd } });
        for (let i = 0; i < rows.length; i += CHUNK) await tx.websitePeriodStat.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ channelId: channelId!, kind, periodStart, periodEnd, ...r })) });
      }
    },
    { timeout: 120_000 }
  );
  summary.written = true;
  return summary;
}
