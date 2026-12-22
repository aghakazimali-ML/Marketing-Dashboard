import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { Platform } from "@/generated/prisma/client";
import { resolveRequestRange } from "@/lib/metrics/request";
import { trimToCoverage } from "@/lib/metrics/coverage";
import { getChannelMetricsForRange, getPostsForRange, leaderBy, rankBy } from "@/lib/metrics/queries";

export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;

  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const { range } = await resolveRequestRange(sp);
  const battleboard = sp.battleboard === "1";

  // Only show the days LinkedIn actually has data for.
  const { shown, shownRange } = await trimToCoverage(Platform.LINKEDIN, range);
  const rows = await getChannelMetricsForRange(Platform.LINKEDIN, shown);
  const posts = await getPostsForRange(shown, Platform.LINKEDIN);

  if (!battleboard) {
    return NextResponse.json({ rows, posts, shownRange });
  }

  // A leader only exists if at least one page reported that metric; "best average" needs both inputs.
  const leaders = {
    engagementRate: leaderBy(rows, (r) => r.engagementRate),
    followerGrowth: leaderBy(rows, (r) => r.newFollowers),
    impressions: leaderBy(rows, (r) => r.impressions),
    clicks: leaderBy(rows, (r) => r.clicks),
    mostActive: leaderBy(rows, (r) => r.postCount),
    bestAverage: leaderBy(rows, (r) =>
      r.engagementRate !== null && r.impressions !== null ? r.engagementRate * Math.log10(r.impressions + 10) : null
    ),
  };

  const bestPost = leaderBy(posts, (p) => p.engagement);

  return NextResponse.json({
    shownRange,
    rows,
    leaders,
    bestPost,
    rankings: {
      byEngagementRate: rankBy(rows, (r) => r.engagementRate),
      byGrowth: rankBy(rows, (r) => r.growthPct),
      byImpressions: rankBy(rows, (r) => r.impressions),
      byClicks: rankBy(rows, (r) => r.clicks),
      byActivity: rankBy(rows, (r) => r.postCount),
    },
  });
}
