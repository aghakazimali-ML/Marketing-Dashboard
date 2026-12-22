import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { resolveRequestRange } from "@/lib/metrics/request";
import { insightsForRange } from "@/lib/insights/build";

export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;

  const { range } = await resolveRequestRange(Object.fromEntries(req.nextUrl.searchParams));
  const report = await insightsForRange(range);
  return NextResponse.json({ ...report, period: range.label, generatedAt: new Date().toISOString() });
}
