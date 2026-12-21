import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { prisma } from "@/lib/db";
import { idSchema } from "@/lib/manual/http";
import { resolveRequestRange } from "@/lib/metrics/request";
import { previousRange } from "@/lib/metrics/periods";
import { getChannelMetricsForRange, getPostsForRange, getSeries, rangeDays, type SeriesGrain } from "@/lib/metrics/queries";

export const runtime = "nodejs";

/** GET ?preset|from|to[&grain]: one social page's numbers for the range, the previous period, its trend and posts. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid page." }, { status: 400 });
  const ch = await prisma.channel.findUnique({ where: { id: id.data }, select: { id: true, name: true, platform: true, handle: true, pageUrl: true } });
  if (!ch || ch.platform === "WEBSITE") return NextResponse.json({ error: "Page not found." }, { status: 404 });

  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const { range } = await resolveRequestRange(sp);
  const grain: SeriesGrain = sp.grain === "week" || sp.grain === "month" ? sp.grain : "day";
  const [rows, prevRows, series, posts] = await Promise.all([
    getChannelMetricsForRange(ch.platform, range),
    getChannelMetricsForRange(ch.platform, previousRange(range)),
    getSeries(ch.platform, range, grain, ch.id),
    getPostsForRange(range, ch.platform),
  ]);
  const pd = rangeDays(previousRange(range));
  const need = Math.round((pd.endDay.getTime() - pd.startDay.getTime()) / 86_400_000) + 1;
  const have = await prisma.channelDailyMetric.count({ where: { channelId: ch.id, date: { gte: pd.startDay, lte: pd.endDay } } });
  return NextResponse.json({
    channel: ch,
    previousComparable: have >= need * 0.95,
    range: { label: range.label },
    current: rows.find((r) => r.channelId === ch.id) ?? null,
    previous: prevRows.find((r) => r.channelId === ch.id) ?? null,
    series,
    grain,
    posts: posts
      .filter((p) => p.channelName === ch.name)
      .sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1))
      .slice(0, 100),
  });
}
