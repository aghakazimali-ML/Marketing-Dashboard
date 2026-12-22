import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { Platform } from "@/generated/prisma/client";
import { resolveRequestRange } from "@/lib/metrics/request";
import { previousRange } from "@/lib/metrics/periods";
import { prisma } from "@/lib/db";
import { trimToCoverage } from "@/lib/metrics/coverage";
import { getChannelMetricsForRange, getPostsForRange, getWebsiteMetrics } from "@/lib/metrics/queries";

export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;

  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const { range } = await resolveRequestRange(sp);
  const prev = previousRange(range);
  const platform = (sp.platform || "FACEBOOK").toUpperCase() as Platform;
  if (!Object.values(Platform).includes(platform)) {
    return NextResponse.json({ error: "Invalid platform" }, { status: 400 });
  }

  if (platform === Platform.WEBSITE) {
    // The website data covers a fixed span. A range reaching past it is trimmed to it, so "All Data" shows the stored
    // span (for example 1 Jan to the last import) instead of counting days that cannot have data.
    const agg = await prisma.websiteDailyMetric.aggregate({ _min: { date: true }, _max: { date: true } });
    const local = (d: Date) => new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    let shown = range;
    let trimmed = false;
    if (agg._min.date && agg._max.date) {
      const first = local(agg._min.date), last = local(agg._max.date);
      const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const startsBefore = dayOf(range.start) < first.getTime() && dayOf(range.end) >= first.getTime();
      const endsAfter = dayOf(range.end) > last.getTime() && dayOf(range.start) <= last.getTime();
      if (startsBefore || endsAfter) { shown = { ...range, start: startsBefore ? first : range.start, end: endsAfter ? last : range.end }; trimmed = true; }
    }
    const [current, previous] = await Promise.all([getWebsiteMetrics(shown), getWebsiteMetrics(trimmed ? previousRange(shown) : prev)]);
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return NextResponse.json({ website: { current, previous }, shownRange: trimmed ? { from: ymd(shown.start), to: ymd(shown.end) } : null });
  }

  // Only show the days this platform actually has data for.
  const { shown, shownRange } = await trimToCoverage(platform, range);
  const shownPrev = shownRange ? previousRange(shown) : prev;
  const [rows, previousRows, posts] = await Promise.all([
    getChannelMetricsForRange(platform, shown),
    getChannelMetricsForRange(platform, shownPrev),
    getPostsForRange(shown, platform),
  ]);
  return NextResponse.json({ rows, previousRows, posts, shownRange });
}
