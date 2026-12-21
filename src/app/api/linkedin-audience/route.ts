import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { prisma } from "@/lib/db";
import { AUDIENCE_DIMENSIONS } from "@/lib/linkedin/labels";

export const runtime = "nodejs";

/** GET: the latest stored follower breakdown for every page that has one (top 25 per table). */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const latest = await prisma.channelAudience.groupBy({ by: ["channelId"], _max: { asOf: true } });
  if (!latest.length) return NextResponse.json({ pages: [] });
  const channels = await prisma.channel.findMany({ where: { id: { in: latest.map((l) => l.channelId) } }, select: { id: true, name: true, platform: true } });
  const pages = [];
  for (const l of latest) {
    const ch = channels.find((c) => c.id === l.channelId);
    if (!ch || !l._max.asOf) continue;
    const rows = await prisma.channelAudience.findMany({ where: { channelId: l.channelId, asOf: l._max.asOf }, orderBy: { followers: "desc" } });
    const tables = Object.fromEntries(AUDIENCE_DIMENSIONS.map((d) => [d, rows.filter((r) => r.dimension === d).slice(0, 25).map((r) => ({ key: r.key, followers: r.followers }))]));
    pages.push({ channelId: ch.id, name: ch.name, platform: ch.platform, asOf: l._max.asOf.toISOString().slice(0, 10), tables });
  }
  pages.sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ pages });
}
