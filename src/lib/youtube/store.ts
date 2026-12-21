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
    totalViews: days.reduce((s, d) => s + d.videoViews, 0), replacesDays, keptDays, warnings: [...parsed.warnings], written: false,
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
        await tx.$executeRaw`
          INSERT INTO "ChannelDailyMetric" ("id", "channelId", "date", "videoViews", "source", "fetchedAt")
          SELECT gen_random_uuid()::text, ${channelId}, t.d, t.v, 'import', now()
          FROM unnest(${p.map((x) => x.date)}::timestamp[], ${p.map((x) => x.videoViews)}::int[]) AS t(d, v)
          ON CONFLICT ("channelId", "date") DO UPDATE SET "videoViews" = EXCLUDED."videoViews", "fetchedAt" = now()
          WHERE "ChannelDailyMetric"."source" = 'import'`;
      }
      for (let i = 0; i < videos.length; i += CHUNK) {
        const part = videos.slice(i, i + CHUNK);
        await tx.post.createMany({ skipDuplicates: true, data: part.map((v) => ({ channelId: channelId!, platform: "YOUTUBE" as const, externalId: v.externalId, title: v.title, permalink: `https://www.youtube.com/watch?v=${v.externalId}`, publishedAt: v.publishedAt, postType: "video" })) });
        const ids = await tx.post.findMany({ where: { channelId, externalId: { in: part.map((v) => v.externalId) } }, select: { id: true, externalId: true } });
        const byExt = new Map(ids.map((x) => [x.externalId, x.id]));
        await tx.postMetrics.deleteMany({ where: { postId: { in: ids.map((x) => x.id) }, date: periodEnd } });
        await tx.postMetrics.createMany({
          data: part.flatMap((v) => {
            const postId = byExt.get(v.externalId);
            return postId ? [{ postId, date: periodEnd, views: v.views, impressions: v.impressions, likes: v.likes, shares: v.shares, ctr: v.ctr, engagementRate: v.engagementRate }] : [];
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
