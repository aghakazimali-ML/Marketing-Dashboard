import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/authorization";
import { idSchema } from "@/lib/manual/http";
import { DIMENSIONS, type Dimension } from "@/lib/searchconsole/parse";
import { getReport } from "@/lib/searchconsole/queries";

/** GET ?dimension=QUERY|PAGE|COUNTRY|DEVICE|APPEARANCE[&period=YYYY-MM-DD_YYYY-MM-DD][&compare=...][&channelId]: one imported report period, optionally compared with another. */
export async function GET(req: NextRequest) {
  const access = await requireUser(req);
  if (!access.ok) return access.response;
  const sp = req.nextUrl.searchParams;
  const dimension = (sp.get("dimension") ?? "QUERY").toUpperCase() as Dimension;
  if (!DIMENSIONS.includes(dimension)) return NextResponse.json({ error: "Invalid report." }, { status: 400 });
  const channelId = sp.get("channelId") ? idSchema.safeParse(sp.get("channelId")) : null;
  if (channelId && !channelId.success) return NextResponse.json({ error: "Invalid website." }, { status: 400 });
  return NextResponse.json(await getReport(dimension, sp.get("period"), sp.get("compare"), channelId?.data));
}
