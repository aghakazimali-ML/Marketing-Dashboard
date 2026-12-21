import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { prisma } from "@/lib/db";
import { resolveRequestRange } from "@/lib/metrics/request";
import { previousRange } from "@/lib/metrics/periods";
import { rangeDays } from "@/lib/metrics/queries";

/** Views per traffic source and country for the selected date range and the range before it (imported YouTube Studio chart data). */
export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;
  const { range } = await resolveRequestRange(Object.fromEntries(req.nextUrl.searchParams));
  const sum = async (r: typeof range) => {
    const { startDay, endDay } = rangeDays(r);
    const rows = await prisma.channelDailyBreakdown.groupBy({ by: ["dimension", "key"], where: { date: { gte: startDay, lte: endDay }, channel: { platform: "YOUTUBE", isActive: true } }, _sum: { value: true } });
    const out: Record<"SOURCE" | "COUNTRY", Map<string, number>> = { SOURCE: new Map(), COUNTRY: new Map() };
    for (const x of rows) if (x.dimension === "SOURCE" || x.dimension === "COUNTRY") out[x.dimension].set(x.key, x._sum.value ?? 0);
    return out;
  };
  const [cur, prev] = await Promise.all([sum(range), sum(previousRange(range))]);
  const list = (d: "SOURCE" | "COUNTRY") => [...cur[d]].map(([key, views]) => ({ key, views, previous: prev[d].get(key) ?? null })).filter((r) => r.views > 0 || (r.previous ?? 0) > 0).sort((a, b) => b.views - a.views);
  return NextResponse.json({ sources: list("SOURCE"), countries: list("COUNTRY") });
}
