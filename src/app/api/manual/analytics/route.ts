import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { ManualError } from "@/lib/manual/service";
import { AnalyticsError, MAX_ANALYTICS_BYTES, parseAnalyticsCsv } from "@/lib/analytics/parse";
import { importAnalytics } from "@/lib/analytics/store";

export const runtime = "nodejs";

/** POST multipart {file: GA4 "Reports snapshot" .csv, channelId | newName, dryRun}. dryRun=true saves nothing. */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_ANALYTICS_BYTES + 100_000) return bad("That file is too large (5 MB maximum).");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return bad("Choose the Google Analytics .csv file.");
    if (file.size > MAX_ANALYTICS_BYTES) return bad("That file is too large (5 MB maximum).");
    const rawId = form?.get("channelId");
    const channelId = typeof rawId === "string" && rawId ? idSchema.safeParse(rawId) : null;
    if (channelId && !channelId.success) return bad("Invalid website.");
    const newName = typeof form?.get("newName") === "string" ? (form!.get("newName") as string) : undefined;
    const dryRun = form?.get("dryRun") !== "false";
    try {
      const parsed = parseAnalyticsCsv(await file.text());
      const summary = await importAnalytics(parsed, { channelId: channelId?.data, newName }, dryRun);
      if (summary.written) {
        await audit("data.imported", { req, actor: g.session, target: `analytics ${summary.periodStart}..${summary.periodEnd}`, meta: { days: summary.days, tables: summary.tables, channel: summary.channel.name } });
      }
      return NextResponse.json({ ...summary, property: parsed.property });
    } catch (e) {
      if (e instanceof AnalyticsError) throw new ManualError(e.message);
      throw e;
    }
  });
}
