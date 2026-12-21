import { prisma } from "@/lib/db";
import { DIMENSIONS, type Dimension, type ParsedExport } from "@/lib/searchconsole/parse";
import { ManualError } from "@/lib/manual/service";

export type ImportSummary = {
  channel: { id: string | null; name: string; created: boolean };
  periodStart: string;
  periodEnd: string;
  days: number;
  totals: { clicks: number; impressions: number; position: number };
  reports: Partial<Record<Dimension, number>>;
  /** Days already stored for this website in this period that the import will overwrite. */
  replacesDays: number;
  replacesReports: number;
  warnings: string[];
  written: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const CHUNK = 500;

export const weightedPosition = (rows: { impressions: number; position: number }[]) => {
  const impr = rows.reduce((s, r) => s + r.impressions, 0);
  return impr ? rows.reduce((s, r) => s + r.position * r.impressions, 0) / impr : 0;
};

/**
 * Store a parsed export. Daily totals are upserted (a newer export wins); the report rows (queries, pages, ...)
 * for exactly the same period are replaced, while other periods are kept so they can be compared later.
 */
export async function importSearchConsole(parsed: ParsedExport, target: { channelId?: string; newName?: string }, dryRun: boolean): Promise<ImportSummary> {
  let channel: { id: string | null; name: string; created: boolean };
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
  const [replacesDays, replacesReports] = channel.id
    ? await Promise.all([
        prisma.searchConsoleDaily.count({ where: { channelId: channel.id, date: { gte: periodStart, lte: periodEnd } } }),
        prisma.searchConsoleRow.count({ where: { channelId: channel.id, periodStart, periodEnd } }),
      ])
    : [0, 0];

  const clicks = days.reduce((s, d) => s + d.clicks, 0);
  const impressions = days.reduce((s, d) => s + d.impressions, 0);
  const summary: ImportSummary = {
    channel,
    periodStart: iso(periodStart),
    periodEnd: iso(periodEnd),
    days: days.length,
    totals: { clicks, impressions, position: Math.round(weightedPosition(days) * 100) / 100 },
    reports: Object.fromEntries(DIMENSIONS.filter((d) => parsed.reports[d]).map((d) => [d, parsed.reports[d]!.length])),
    replacesDays,
    replacesReports,
    warnings: parsed.warnings,
    written: false,
  };
  if (dryRun) return summary;

  await prisma.$transaction(
    async (tx) => {
      let channelId = channel.id;
      if (!channelId) {
        channelId = (await tx.channel.create({ data: { platform: "WEBSITE", name: channel.name, isActive: true, notes: "search-console-import" }, select: { id: true } })).id;
        summary.channel = { id: channelId, name: channel.name, created: true };
      }
      for (let i = 0; i < days.length; i += CHUNK) {
        const part = days.slice(i, i + CHUNK);
        await tx.$executeRaw`
          INSERT INTO "SearchConsoleDaily" ("id", "channelId", "date", "clicks", "impressions", "position", "source", "importedAt")
          SELECT gen_random_uuid()::text, ${channelId}, d, c, im, p, 'import', now()
          FROM unnest(${part.map((x) => x.date)}::timestamp[], ${part.map((x) => x.clicks)}::int[], ${part.map((x) => x.impressions)}::int[], ${part.map((x) => x.position)}::float8[]) AS t(d, c, im, p)
          ON CONFLICT ("channelId", "date") DO UPDATE SET "clicks" = EXCLUDED."clicks", "impressions" = EXCLUDED."impressions", "position" = EXCLUDED."position", "source" = 'import', "importedAt" = now()`;
      }
      for (const dim of DIMENSIONS) {
        const rows = parsed.reports[dim];
        if (!rows) continue;
        await tx.searchConsoleRow.deleteMany({ where: { channelId, dimension: dim, periodStart, periodEnd } });
        for (let i = 0; i < rows.length; i += CHUNK) {
          await tx.searchConsoleRow.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ channelId: channelId!, dimension: dim, periodStart, periodEnd, ...r })) });
        }
      }
    },
    { timeout: 120_000 }
  );
  summary.written = true;
  return summary;
}
