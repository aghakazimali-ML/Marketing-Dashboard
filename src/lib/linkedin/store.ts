import { prisma } from "@/lib/db";
import { ManualError } from "@/lib/manual/service";
import type { ParsedLinkedIn, Region } from "@/lib/linkedin/parse";
import { AUDIENCE_DIMENSIONS } from "@/lib/linkedin/labels";

export type RegionSummary = {
  region: string;
  channelName: string;
  channelExists: boolean;
  periodStart: string;
  periodEnd: string;
  days: number;
  posts: number;
  totals: { impressions: number; clicks: number; reactions: number; newFollowers: number };
  audience: Record<string, number>;
  /** Days already stored from an earlier import (they are replaced). */
  replacesDays: number;
  /** Days that hold fetched or hand-entered numbers (they are kept). */
  keptDays: number;
  warnings: string[];
};
export type LinkedInSummary = { regions: RegionSummary[]; warnings: string[]; written: boolean };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export function defaultChannelName(region: string) {
  const r = region.trim().toLowerCase();
  const label = r === "apac" ? "APAC" : r === "uk and europe" || r === "uk & europe" ? "UK & Europe" : region.trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return `NETS International ${label}`.slice(0, 120);
}

export async function importLinkedIn(parsed: ParsedLinkedIn, names: Record<string, string>, dryRun: boolean): Promise<LinkedInSummary> {
  const plan = [];
  const used = new Set<string>();
  for (const r of parsed.regions) {
    const name = (names[r.region] ?? "").trim() || defaultChannelName(r.region);
    if (name.length > 120) throw new ManualError("A page name is too long.");
    if (used.has(name.toLowerCase())) throw new ManualError(`Two regions would use the same page name "${name}".`);
    used.add(name.toLowerCase());
    const existing = await prisma.channel.findFirst({ where: { platform: "LINKEDIN", name }, select: { id: true } });
    let replacesDays = 0;
    let keptDays = 0;
    if (existing) {
      const rows = await prisma.channelDailyMetric.findMany({ where: { channelId: existing.id, date: { in: r.days.map((d) => d.date) } }, select: { source: true } });
      replacesDays = rows.filter((x) => x.source === "import").length;
      keptDays = rows.length - replacesDays;
    }
    plan.push({ r, name, existingId: existing?.id ?? null, replacesDays, keptDays });
  }

  const summaries: RegionSummary[] = plan.map(({ r, name, existingId, replacesDays, keptDays }) => ({
    region: r.region,
    channelName: name,
    channelExists: !!existingId,
    periodStart: iso(r.periodStart),
    periodEnd: iso(r.periodEnd),
    days: r.days.length,
    posts: r.posts.length,
    totals: {
      impressions: r.days.reduce((s, d) => s + d.impressions, 0),
      clicks: r.days.reduce((s, d) => s + d.clicks, 0),
      reactions: r.days.reduce((s, d) => s + d.likes, 0),
      newFollowers: r.days.reduce((s, d) => s + (d.newFollowers ?? 0), 0),
    },
    audience: Object.fromEntries(AUDIENCE_DIMENSIONS.filter((d) => r.audience[d]).map((d) => [d, r.audience[d]!.length])),
    replacesDays,
    keptDays,
    warnings: [...r.warnings, ...(keptDays ? [`${keptDays} days already hold fetched or hand-entered numbers and keep them`] : [])],
  }));
  const result: LinkedInSummary = { regions: summaries, warnings: parsed.warnings, written: false };
  if (dryRun) return result;

  // One transaction per region so one bad page never leaves another half written.
  for (const p of plan) {
    await prisma.$transaction(async (tx) => {
      const channelId = p.existingId ?? (await tx.channel.create({ data: { platform: "LINKEDIN", name: p.name, isActive: true, notes: "linkedin-import" }, select: { id: true } })).id;
      await writeRegion(tx, channelId, p.r);
    }, { timeout: 120_000 });
  }
  result.written = true;
  return result;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function writeRegion(tx: Tx, channelId: string, r: Region) {
  const { days } = r;
  for (let i = 0; i < days.length; i += CHUNK) {
    const p = days.slice(i, i + CHUNK);
    await tx.$executeRaw`
      INSERT INTO "ChannelDailyMetric" ("id", "channelId", "date", "newFollowers", "impressions", "reach", "engagement", "likes", "comments", "shares", "clicks", "source", "fetchedAt")
      SELECT gen_random_uuid()::text, ${channelId}, t.d, t.nf, t.im, t.re, t.en, t.li, t.co, t.sh, t.cl, 'import', now()
      FROM unnest(${p.map((x) => x.date)}::timestamp[], ${p.map((x) => x.newFollowers)}::int[], ${p.map((x) => x.impressions)}::int[], ${p.map((x) => x.reach)}::int[],
        ${p.map((x) => x.engagement)}::int[], ${p.map((x) => x.likes)}::int[], ${p.map((x) => x.comments)}::int[], ${p.map((x) => x.shares)}::int[], ${p.map((x) => x.clicks)}::int[])
        AS t(d, nf, im, re, en, li, co, sh, cl)
      ON CONFLICT ("channelId", "date") DO UPDATE SET
        "newFollowers" = EXCLUDED."newFollowers", "impressions" = EXCLUDED."impressions", "reach" = EXCLUDED."reach", "engagement" = EXCLUDED."engagement",
        "likes" = EXCLUDED."likes", "comments" = EXCLUDED."comments", "shares" = EXCLUDED."shares", "clicks" = EXCLUDED."clicks", "fetchedAt" = now()
      WHERE "ChannelDailyMetric"."source" = 'import'`;
  }

  const asOf = r.periodEnd;
  for (let i = 0; i < r.posts.length; i += CHUNK) {
    const part = r.posts.slice(i, i + CHUNK);
    await tx.post.createMany({
      skipDuplicates: true,
      data: part.map((p) => ({ channelId, platform: "LINKEDIN" as const, externalId: p.externalId, title: p.title || null, content: p.content || null, permalink: p.permalink, publishedAt: p.publishedAt, postType: p.postType })),
    });
    const ids = await tx.post.findMany({ where: { channelId, externalId: { in: part.map((p) => p.externalId) } }, select: { id: true, externalId: true } });
    const byExt = new Map(ids.map((x) => [x.externalId, x.id]));
    await tx.postMetrics.deleteMany({ where: { postId: { in: ids.map((x) => x.id) }, date: asOf } });
    await tx.postMetrics.createMany({
      data: part.flatMap((p) => {
        const postId = byExt.get(p.externalId);
        return postId ? [{ postId, date: asOf, impressions: p.impressions, views: p.views, clicks: p.clicks, likes: p.likes, comments: p.comments, shares: p.shares, engagementRate: p.engagementRate, ctr: p.ctr }] : [];
      }),
    });
  }

  for (const dim of AUDIENCE_DIMENSIONS) {
    const rows = r.audience[dim];
    if (!rows) continue;
    await tx.channelAudience.deleteMany({ where: { channelId, dimension: dim, asOf } });
    const seen = new Map<string, number>();
    for (const x of rows) seen.set(x.key, (seen.get(x.key) ?? 0) + x.followers);
    await tx.channelAudience.createMany({ data: [...seen].map(([key, followers]) => ({ channelId, dimension: dim, asOf, key, followers })) });
  }
}
