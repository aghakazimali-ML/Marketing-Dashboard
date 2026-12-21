import { prisma } from "@/lib/db";
import { ManualError } from "@/lib/manual/service";
import type { ParsedFacebook } from "@/lib/facebook/parse";

export type FacebookSummary = {
  channel: { id: string | null; name: string; created: boolean };
  files: ParsedFacebook["files"];
  periodStart: string;
  periodEnd: string;
  days: number;
  replacesDays: number;
  keptDays: number;
  warnings: string[];
  written: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export type MetaPlatform = "FACEBOOK" | "INSTAGRAM";

export async function importFacebook(parsed: ParsedFacebook, target: { channelId?: string; newName?: string }, dryRun: boolean, platform: MetaPlatform = "FACEBOOK"): Promise<FacebookSummary> {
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
    replacesDays,
    keptDays,
    warnings: [...parsed.warnings],
    written: false,
  };
  if (keptDays) summary.warnings.unshift(`${keptDays} of these days already have fetched or hand-entered numbers; those days keep them.`);
  if (dryRun) return summary;

  await prisma.$transaction(
    async (tx) => {
      let channelId = channel.id;
      if (!channelId) {
        channelId = (await tx.channel.create({ data: { platform, name: channel.name, isActive: true, notes: `${platform.toLowerCase()}-import` }, select: { id: true } })).id;
        summary.channel = { id: channelId, name: channel.name, created: true };
      }
      for (let i = 0; i < days.length; i += CHUNK) {
        const p = days.slice(i, i + CHUNK);
        await tx.$executeRaw`
          INSERT INTO "ChannelDailyMetric" ("id", "channelId", "date", "impressions", "profileVisits", "clicks", "newFollowers", "engagement", "reach", "source", "fetchedAt")
          SELECT gen_random_uuid()::text, ${channelId}, t.d, t.im, t.pv, t.cl, t.nf, t.en, t.re, 'import', now()
          FROM unnest(${p.map((x) => x.date)}::timestamp[], ${p.map((x) => x.impressions)}::int[], ${p.map((x) => x.profileVisits)}::int[], ${p.map((x) => x.clicks)}::int[],
            ${p.map((x) => x.newFollowers)}::int[], ${p.map((x) => x.engagement)}::int[], ${p.map((x) => x.reach)}::int[]) AS t(d, im, pv, cl, nf, en, re)
          ON CONFLICT ("channelId", "date") DO UPDATE SET
            "impressions" = COALESCE(EXCLUDED."impressions", "ChannelDailyMetric"."impressions"),
            "profileVisits" = COALESCE(EXCLUDED."profileVisits", "ChannelDailyMetric"."profileVisits"),
            "clicks" = COALESCE(EXCLUDED."clicks", "ChannelDailyMetric"."clicks"),
            "newFollowers" = COALESCE(EXCLUDED."newFollowers", "ChannelDailyMetric"."newFollowers"),
            "engagement" = COALESCE(EXCLUDED."engagement", "ChannelDailyMetric"."engagement"),
            "reach" = COALESCE(EXCLUDED."reach", "ChannelDailyMetric"."reach"),
            "fetchedAt" = now()
          WHERE "ChannelDailyMetric"."source" = 'import'`;
      }
    },
    { timeout: 120_000 }
  );
  summary.written = true;
  return summary;
}
