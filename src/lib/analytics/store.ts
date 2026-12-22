import { prisma } from "@/lib/db";
import { ManualError } from "@/lib/manual/service";
import { STAT_KINDS, type ParsedAnalytics, type StatKind } from "@/lib/analytics/parse";

export type AnalyticsSummary = {
  channel: { id: string | null; name: string; created: boolean };
  periodStart: string;
  periodEnd: string;
  days: number;
  totals: { users: number; newUsers: number };
  tables: Partial<Record<StatKind, number>>;
  /** Days that already hold values from an earlier import and will be overwritten. */
  replacesDays: number;
  /** Days that hold fetched or hand-entered values and are left untouched. */
  keptDays: number;
  warnings: string[];
  written: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export async function importAnalytics(parsed: ParsedAnalytics, target: { channelId?: string; newName?: string }, dryRun: boolean): Promise<AnalyticsSummary> {
  let channel: AnalyticsSummary["channel"];
  if (target.channelId) {
    const ch = await prisma.channel.findUnique({ where: { id: target.channelId }, select: { id: true, name: true, platform: true } });
    if (!ch) throw new ManualError("That website no longer exists.");
    if (ch.platform !== "WEBSITE") throw new ManualError("Choose a website channel.");
    channel = { id: ch.id, name: ch.name, created: false };
  } else {
    const name = (target.newName ?? "").trim();
    if (!name) throw new ManualError("Choose a website, or enter a name to create one.");
    if (name.length > 120) throw new ManualError("The website name is too long.");
    const existing = await prisma.channel.findFirst({ where: { platform: "WEBSITE", name }, select: { id: true } });
    channel = { id: existing?.id ?? null, name, created: !existing };
  }

  const { periodStart, periodEnd, days } = parsed;
  const dates = days.map((d) => d.date);
  let replacesDays = 0;
  let keptDays = 0;
  if (channel.id && dates.length) {
    const existing = await prisma.websiteDailyMetric.findMany({ where: { propertyChannelId: channel.id, date: { in: dates } }, select: { source: true } });
    replacesDays = existing.filter((e) => e.source === "import").length;
    keptDays = existing.length - replacesDays;
  }
  const summary: AnalyticsSummary = {
    channel,
    periodStart: iso(periodStart),
    periodEnd: iso(periodEnd),
    days: days.length,
    totals: { users: days.reduce((s, d) => s + (d.users ?? 0), 0), newUsers: days.reduce((s, d) => s + (d.newUsers ?? 0), 0) },
    tables: Object.fromEntries(STAT_KINDS.filter((k) => parsed.stats[k]).map((k) => [k, parsed.stats[k]!.length])),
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
        channelId = (await tx.channel.create({ data: { platform: "WEBSITE", name: channel.name, isActive: true, notes: "analytics-import" }, select: { id: true } })).id;
        summary.channel = { id: channelId, name: channel.name, created: true };
      }
      for (let i = 0; i < days.length; i += CHUNK) {
        const part = days.slice(i, i + CHUNK);
        await tx.$executeRaw`
          INSERT INTO "WebsiteDailyMetric" ("id", "propertyChannelId", "date", "users", "newUsers", "sessions", "bounceRate", "avgSessionDurationSec", "conversions", "source", "fetchedAt")
          SELECT gen_random_uuid()::text, ${channelId}, d, u, n, s, b, a, c, 'import', now()
          FROM unnest(${part.map((x) => x.date)}::timestamp[], ${part.map((x) => x.users)}::int[], ${part.map((x) => x.newUsers)}::int[], ${part.map((x) => x.sessions ?? null)}::int[], ${part.map((x) => x.bounceRate ?? null)}::float8[], ${part.map((x) => x.avgSessionDurationSec ?? null)}::float8[], ${part.map((x) => x.conversions ?? null)}::int[]) AS t(d, u, n, s, b, a, c)
          ON CONFLICT ("propertyChannelId", "date") DO UPDATE
            SET "users" = COALESCE(EXCLUDED."users", "WebsiteDailyMetric"."users"), "newUsers" = COALESCE(EXCLUDED."newUsers", "WebsiteDailyMetric"."newUsers"),
                "sessions" = COALESCE(EXCLUDED."sessions", "WebsiteDailyMetric"."sessions"), "bounceRate" = COALESCE(EXCLUDED."bounceRate", "WebsiteDailyMetric"."bounceRate"),
                "avgSessionDurationSec" = COALESCE(EXCLUDED."avgSessionDurationSec", "WebsiteDailyMetric"."avgSessionDurationSec"), "conversions" = COALESCE(EXCLUDED."conversions", "WebsiteDailyMetric"."conversions"), "fetchedAt" = now()
            WHERE "WebsiteDailyMetric"."source" = 'import'`;
      }
      for (const kind of STAT_KINDS) {
        const rows = parsed.stats[kind];
        if (!rows) continue;
        await tx.websitePeriodStat.deleteMany({ where: { channelId, kind, periodStart, periodEnd } });
        for (let i = 0; i < rows.length; i += CHUNK) {
          await tx.websitePeriodStat.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ channelId: channelId!, kind, periodStart, periodEnd, ...r })) });
        }
      }
    },
    { timeout: 120_000 }
  );
  summary.written = true;
  return summary;
}

export async function listStatPeriods(channelId?: string, platform: "WEBSITE" | "YOUTUBE" = "WEBSITE") {
  const rows = await prisma.websitePeriodStat.groupBy({
    by: ["channelId", "periodStart", "periodEnd"],
    where: { channel: { platform }, ...(channelId ? { channelId } : {}) },
    orderBy: [{ periodEnd: "desc" }, { periodStart: "desc" }],
  });
  return rows.map((r) => ({ channelId: r.channelId, start: iso(r.periodStart), end: iso(r.periodEnd) }));
}

export async function getStats(channelId: string, start: string, end: string) {
  const rows = await prisma.websitePeriodStat.findMany({
    where: { channelId, periodStart: new Date(`${start}T00:00:00Z`), periodEnd: new Date(`${end}T00:00:00Z`) },
    orderBy: { value: "desc" },
    take: 5000,
  });
  const out: Record<string, { key: string; value: number }[]> = {};
  for (const r of rows) (out[r.kind] ??= []).push({ key: r.key, value: r.value });
  return out;
}
