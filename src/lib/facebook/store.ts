import { prisma } from "@/lib/db";
import { ManualError } from "@/lib/manual/service";
import type { ParsedFacebook } from "@/lib/facebook/parse";

export type FacebookSummary = {
  channel: { id: string | null; name: string; created: boolean };
  files: ParsedFacebook["files"];
  periodStart: string;
  periodEnd: string;
  days: number;
  posts: number;
  replacesDays: number;
  keptDays: number;
  warnings: string[];
  written: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export type MetaPlatform = "FACEBOOK" | "INSTAGRAM";

export async function importFacebook(parsed: ParsedFacebook, target: { channelId?: string; newName?: string }, dryRun: boolean, platform: MetaPlatform = "FACEBOOK", totalFollowers?: number): Promise<FacebookSummary> {
  let channel: FacebookSummary["channel"];
  if (target.channelId) {
    const ch = await prisma.channel.findUnique({ where: { id: target.channelId }, select: { id: true, name: true, platform: true } });
    if (!ch) throw new ManualError("That page no longer exists.");
    if (ch.platform !== platform) throw new ManualError(`Choose a${platform === "FACEBOOK" ? " Facebook page" : "n Instagram account"}.`);
    channel = { id: ch.id, name: ch.name, created: false };
  } else {
    const name = (target.newName ?? "").trim();
    if (!name) throw new ManualError(`Choose ${platform === "FACEBOOK" ? "a Facebook page" : "an Instagram account"}, or enter a name to create one.`);
    if (name.length > 120) throw new ManualError("The page name is too long.");
    const existing = await prisma.channel.findFirst({ where: { platform, name }, select: { id: true } });
    channel = { id: existing?.id ?? null, name, created: !existing };
  }

  const { days } = parsed;
  // Meta only exports new follows per day. Given today's total, work backwards to a running total per day.
  const running = new Map<number, number>();
  if (totalFollowers != null) {
    let left = totalFollowers;
    for (let i = days.length - 1; i >= 0; i--) {
      running.set(i, Math.max(0, left));
      left -= days[i].newFollowers ?? 0;
    }
  }
  let replacesDays = 0;
  let keptDays = 0;
  if (channel.id) {
    const existing = await prisma.channelDailyMetric.findMany({ where: { channelId: channel.id, date: { in: days.map((d) => d.date) } }, select: { source: true } });
    replacesDays = existing.filter((e) => e.source === "import").length;
    keptDays = existing.length - replacesDays;
  }
  const summary: FacebookSummary = {
    channel,
    files: parsed.files,
    periodStart: iso(parsed.periodStart),
    periodEnd: iso(parsed.periodEnd),
    days: days.length,
    posts: parsed.posts.length,
    replacesDays,
    keptDays,
    warnings: totalFollowers != null
      ? [...parsed.warnings.filter((w) => !w.includes("no running follower total")), `Followers: ${totalFollowers.toLocaleString("en")} on ${iso(parsed.periodEnd)}; earlier days are worked out backwards from the daily new follows (unfollows are not in Meta's files, so older totals are approximate).`]
      : [...parsed.warnings],
    written: false,
  };
  if (channel.id && parsed.posts.length) {
    const have = await prisma.post.count({ where: { channelId: channel.id, externalId: { in: parsed.posts.map((p) => p.externalId) } } });
    if (have) summary.warnings.unshift(`${have} of these posts are already stored; their numbers are replaced with the new totals.`);
  }
  if (keptDays) summary.warnings.unshift(`${keptDays} of these days already have fetched or hand-entered numbers; those days keep them.`);
  if (dryRun) return summary;

  await prisma.$transaction(
    async (tx) => {
      let channelId = channel.id;
      if (!channelId) {
        channelId = (await tx.channel.create({ data: { platform, name: channel.name, isActive: true, notes: `${platform.toLowerCase()}-import` }, select: { id: true } })).id;
        summary.channel = { id: channelId, name: channel.name, created: true };
      }
      for (let i = 0; i < parsed.posts.length; i += CHUNK) {
        const part = parsed.posts.slice(i, i + CHUNK);
        await tx.post.createMany({
          skipDuplicates: true,
          data: part.map((p) => ({ channelId: channelId!, platform, externalId: p.externalId, title: p.title || null, content: p.content || null, permalink: p.permalink, publishedAt: p.publishedAt, postType: p.postType })),
        });
        const ids = await tx.post.findMany({ where: { channelId, externalId: { in: part.map((p) => p.externalId) } }, select: { id: true, externalId: true } });
        const byExt = new Map(ids.map((x) => [x.externalId, x.id]));
        await tx.postMetrics.deleteMany({ where: { postId: { in: ids.map((x) => x.id) }, date: parsed.asOf } });
        await tx.postMetrics.createMany({
          data: part.flatMap((p) => {
            const postId = byExt.get(p.externalId);
            return postId ? [{ postId, date: parsed.asOf, impressions: p.views, views: p.views, reach: p.reach, clicks: p.clicks, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves, engagementRate: p.engagementRate, ctr: p.ctr }] : [];
          }),
        });
      }
      for (let i = 0; i < days.length; i += CHUNK) {
        const p = days.slice(i, i + CHUNK);
        await tx.$executeRaw`
          INSERT INTO "ChannelDailyMetric" ("id", "channelId", "date", "impressions", "profileVisits", "clicks", "newFollowers", "engagement", "reach", "followers", "source", "fetchedAt")
          SELECT gen_random_uuid()::text, ${channelId}, t.d, t.im, t.pv, t.cl, t.nf, t.en, t.re, t.fo, 'import', now()
          FROM unnest(${p.map((x) => x.date)}::timestamp[], ${p.map((x) => x.impressions)}::int[], ${p.map((x) => x.profileVisits)}::int[], ${p.map((x) => x.clicks)}::int[],
            ${p.map((x) => x.newFollowers)}::int[], ${p.map((x) => x.engagement)}::int[], ${p.map((x) => x.reach)}::int[],
            ${p.map((_, j) => running.get(i + j) ?? null)}::int[]) AS t(d, im, pv, cl, nf, en, re, fo)
          ON CONFLICT ("channelId", "date") DO UPDATE SET
            "impressions" = COALESCE(EXCLUDED."impressions", "ChannelDailyMetric"."impressions"),
            "profileVisits" = COALESCE(EXCLUDED."profileVisits", "ChannelDailyMetric"."profileVisits"),
            "clicks" = COALESCE(EXCLUDED."clicks", "ChannelDailyMetric"."clicks"),
            "newFollowers" = COALESCE(EXCLUDED."newFollowers", "ChannelDailyMetric"."newFollowers"),
            "engagement" = COALESCE(EXCLUDED."engagement", "ChannelDailyMetric"."engagement"),
            "reach" = COALESCE(EXCLUDED."reach", "ChannelDailyMetric"."reach"),
            "followers" = COALESCE(EXCLUDED."followers", "ChannelDailyMetric"."followers"),
            "fetchedAt" = now()
          WHERE "ChannelDailyMetric"."source" = 'import'`;
      }
    },
    { timeout: 120_000 }
  );
  summary.written = true;
  return summary;
}
