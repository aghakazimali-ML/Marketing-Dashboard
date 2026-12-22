import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { prisma } from "@/lib/db";
import { resolveRequestRange } from "@/lib/metrics/request";
import { subYears } from "date-fns";
import { previousRange } from "@/lib/metrics/periods";
import { rangeDays } from "@/lib/metrics/queries";
import { getCoverage, getSearchDays, summarize } from "@/lib/searchconsole/queries";
import { idSchema } from "@/lib/manual/http";

/** GET ?preset|from|to[&channelId]: daily Search Console totals for the range and the previous period of equal length. */
export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const { range } = await resolveRequestRange(sp);
  const prev = sp.compare === "year" ? { ...range, start: subYears(range.start, 1), end: subYears(range.end, 1) } : previousRange(range);
  const channelId = sp.channelId ? idSchema.safeParse(sp.channelId) : null;
  if (channelId && !channelId.success) return NextResponse.json({ error: "Invalid website." }, { status: 400 });
  const ch = channelId?.data;

  const coverage = await getCoverage(ch);
  const asked = rangeDays(range);
  // The data covers a fixed span (for example 1 Jan to the last export day). A range that reaches past it is trimmed to it,
  // so "All Data" shows the whole stored span instead of warning about days that cannot exist.
  const day = (k: string) => new Date(`${k}T00:00:00.000Z`);
  const cur = {
    startDay: coverage.first && asked.startDay < day(coverage.first) && asked.endDay >= day(coverage.first) ? day(coverage.first) : asked.startDay,
    endDay: coverage.last && asked.endDay > day(coverage.last) && asked.startDay <= day(coverage.last) ? day(coverage.last) : asked.endDay,
  };
  const pr = rangeDays(prev);
  const [days, prevDays, channels] = await Promise.all([
    getSearchDays(cur.startDay, cur.endDay, ch),
    getSearchDays(pr.startDay, pr.endDay, ch),
    prisma.channel.findMany({ where: { platform: "WEBSITE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return NextResponse.json({
    channels,
    coverage,
    days,
    totals: summarize(days),
    previous: prevDays.length ? summarize(prevDays) : null,
    previousDays: prevDays,
    haveDays: days.length,
    needDays: Math.round((cur.endDay.getTime() - cur.startDay.getTime()) / 86_400_000) + 1,
    previousHaveDays: prevDays.length,
    previousNeedDays: Math.round((pr.endDay.getTime() - pr.startDay.getTime()) / 86_400_000) + 1,
    range: { from: cur.startDay.toISOString().slice(0, 10), to: cur.endDay.toISOString().slice(0, 10) },
    previousRange: { from: pr.startDay.toISOString().slice(0, 10), to: pr.endDay.toISOString().slice(0, 10) },
  });
}
