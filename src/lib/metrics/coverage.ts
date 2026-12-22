import type { Platform } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { DateRange } from "@/lib/metrics/periods";

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const localDay = (d: Date) => new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * A platform's stored data covers a fixed span (for example LinkedIn only from 20 Dec). A range reaching past it is
 * trimmed to the span, so days that cannot have data are not counted or shown as empty.
 */
export async function trimToCoverage(platform: Platform, range: DateRange): Promise<{ shown: DateRange; shownRange: { from: string; to: string } | null }> {
  const agg = await prisma.channelDailyMetric.aggregate({
    where: { channel: { platform, isActive: true } },
    _min: { date: true },
    _max: { date: true },
  });
  if (!agg._min.date || !agg._max.date) return { shown: range, shownRange: null };
  const first = localDay(agg._min.date), last = localDay(agg._max.date);
  const startsBefore = dayOf(range.start) < first.getTime() && dayOf(range.end) >= first.getTime();
  const endsAfter = dayOf(range.end) > last.getTime() && dayOf(range.start) <= last.getTime();
  if (!startsBefore && !endsAfter) return { shown: range, shownRange: null };
  const shown = { ...range, start: startsBefore ? first : range.start, end: endsAfter ? last : range.end };
  return { shown, shownRange: { from: ymd(shown.start), to: ymd(shown.end) } };
}
