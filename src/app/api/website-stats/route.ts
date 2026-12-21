import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/authorization";
import { prisma } from "@/lib/db";
import { getStats, listStatPeriods } from "@/lib/analytics/store";

export const runtime = "nodejs";
const q = z.object({ channelId: z.string().min(1).max(64).optional(), platform: z.enum(["WEBSITE", "YOUTUBE"]).optional(), period: z.string().regex(/^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/).optional() });

/** GET: stored GA4 period tables. Without `period` returns the available periods and the newest one's tables. */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const p = q.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const periods = await listStatPeriods(p.data.channelId, p.data.platform);
  const chosen = p.data.period ? periods.find((x) => `${x.start}_${x.end}` === p.data.period) : periods[0];
  if (!chosen) return NextResponse.json({ periods, selected: null, stats: {}, channelName: null });
  const [stats, ch] = await Promise.all([getStats(chosen.channelId, chosen.start, chosen.end), prisma.channel.findUnique({ where: { id: chosen.channelId }, select: { name: true } })]);
  const posts = p.data.platform === "YOUTUBE" ? await prisma.post.findMany({ where: { channelId: chosen.channelId }, select: { externalId: true, title: true }, take: 2000 }) : [];
  return NextResponse.json({ periods, selected: chosen, stats, channelName: ch?.name ?? null, titles: Object.fromEntries(posts.map((x) => [x.externalId, x.title ?? x.externalId])) });
}
