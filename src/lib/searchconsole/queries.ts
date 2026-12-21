import { prisma } from "@/lib/db";
import { dayKey } from "@/lib/metrics/dates";
import { DIMENSIONS, type Dimension } from "@/lib/searchconsole/parse";
import { weightedPosition } from "@/lib/searchconsole/store";

export type Totals = { clicks: number; impressions: number; ctr: number | null; position: number | null };
export type DayPoint = Totals & { date: string };

const r2 = (n: number) => Math.round(n * 100) / 100;
export const ctrOf = (clicks: number, impressions: number) => (impressions > 0 ? (clicks / impressions) * 100 : null);

function totalsOf(days: { clicks: number; impressions: number; position: number }[]): Totals {
  const clicks = days.reduce((s, d) => s + d.clicks, 0);
  const impressions = days.reduce((s, d) => s + d.impressions, 0);
  return { clicks, impressions, ctr: ctrOf(clicks, impressions) === null ? null : r2(ctrOf(clicks, impressions)!), position: days.length && impressions ? r2(weightedPosition(days)) : null };
}

/** Daily Search Console totals between two UTC days (inclusive). Several websites on one day add up. */
export async function getSearchDays(start: Date, end: Date, channelId?: string): Promise<DayPoint[]> {
  const rows = await prisma.searchConsoleDaily.findMany({
    where: { date: { gte: start, lte: end }, ...(channelId ? { channelId } : {}) },
    orderBy: { date: "asc" },
    select: { date: true, clicks: true, impressions: true, position: true },
  });
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) byDay.set(dayKey(r.date), [...(byDay.get(dayKey(r.date)) ?? []), r]);
  return [...byDay.entries()].map(([date, list]) => ({ date, ...totalsOf(list) }));
}

export const summarize = (days: DayPoint[]): Totals => totalsOf(days.map((d) => ({ clicks: d.clicks, impressions: d.impressions, position: d.position ?? 0 })));

export async function getCoverage(channelId?: string) {
  const agg = await prisma.searchConsoleDaily.aggregate({ where: channelId ? { channelId } : {}, _min: { date: true }, _max: { date: true }, _count: true });
  return { first: agg._min.date ? dayKey(agg._min.date) : null, last: agg._max.date ? dayKey(agg._max.date) : null, days: agg._count };
}

export type PeriodInfo = { start: string; end: string; days: number; rows: number };

export async function listPeriods(dimension: Dimension, channelId?: string): Promise<PeriodInfo[]> {
  const groups = await prisma.searchConsoleRow.groupBy({
    by: ["periodStart", "periodEnd"],
    where: { dimension, ...(channelId ? { channelId } : {}) },
    _count: true,
  });
  return groups
    .map((g) => ({ start: dayKey(g.periodStart), end: dayKey(g.periodEnd), days: Math.round((g.periodEnd.getTime() - g.periodStart.getTime()) / 86_400_000) + 1, rows: g._count }))
    .sort((a, b) => (a.end === b.end ? b.days - a.days : a.end < b.end ? 1 : -1));
}

export type ReportLine = {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  /** The same row in the comparison period (null when it did not appear there). */
  compare: { clicks: number; impressions: number; ctr: number | null; position: number | null } | null;
  /** Change in clicks per day vs the comparison period, in percent (null when not comparable). */
  clicksChangePct: number | null;
};

const parsePeriod = (p: string | null | undefined) => {
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(p ?? "");
  if (!m) return null;
  const start = new Date(`${m[1]}T00:00:00Z`);
  const end = new Date(`${m[2]}T00:00:00Z`);
  return Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end ? null : { start, end, days: Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1 };
};

async function loadRows(dimension: Dimension, p: { start: Date; end: Date }, channelId?: string) {
  const rows = await prisma.searchConsoleRow.findMany({
    where: { dimension, periodStart: p.start, periodEnd: p.end, ...(channelId ? { channelId } : {}) },
    select: { key: true, clicks: true, impressions: true, position: true },
  });
  // The same key from several websites adds up (clicks, impressions; position weighted by impressions).
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.key, [...(by.get(r.key) ?? []), r]);
  return new Map([...by.entries()].map(([key, list]) => [key, { key, ...totalsOf(list) }]));
}

export async function getReport(dimension: Dimension, period: string | null, compare: string | null, channelId?: string) {
  if (!DIMENSIONS.includes(dimension)) throw new Error("bad dimension");
  const periods = await listPeriods(dimension, channelId);
  const sel = parsePeriod(period) ?? (periods[0] ? parsePeriod(`${periods[0].start}_${periods[0].end}`) : null);
  if (!sel) return { periods, selected: null, compare: null, rows: [] as ReportLine[], truncated: false };
  const cmp = parsePeriod(compare);
  const [current, previous] = await Promise.all([loadRows(dimension, sel, channelId), cmp ? loadRows(dimension, cmp, channelId) : Promise.resolve(null)]);
  const perDay = (n: number, days: number) => n / days;
  let lines: ReportLine[] = [...current.values()].map((r) => {
    const p = previous?.get(r.key);
    const prevDay = p && cmp ? perDay(p.clicks, cmp.days) : null;
    return {
      key: r.key,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
      compare: p ? { clicks: p.clicks, impressions: p.impressions, ctr: p.ctr, position: p.position } : null,
      clicksChangePct: prevDay && prevDay > 0 ? r2(((perDay(r.clicks, sel.days) - prevDay) / prevDay) * 100) : null,
    };
  });
  lines.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  const MAX = 2000;
  const truncated = lines.length > MAX;
  lines = lines.slice(0, MAX);
  return {
    periods,
    selected: { start: dayKey(sel.start), end: dayKey(sel.end), days: sel.days },
    compare: cmp ? { start: dayKey(cmp.start), end: dayKey(cmp.end), days: cmp.days } : null,
    rows: lines,
    truncated,
  };
}
