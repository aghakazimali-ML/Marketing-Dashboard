import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { ManualError } from "@/lib/manual/service";
import { ExportError, parseExportZip } from "@/lib/searchconsole/parse";
import { importSearchConsole } from "@/lib/searchconsole/store";

export const runtime = "nodejs";
const MAX_ZIP_BYTES = 25_000_000;

/**
 * POST multipart {file: Search Console export .zip, channelId | newName, dryRun}.
 * With dryRun=true nothing is saved: the answer says what the file contains and what it would replace.
 */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_ZIP_BYTES + 100_000) return bad("That file is too large (25 MB maximum).");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return bad("Choose the Search Console .zip file.");
    if (file.size > MAX_ZIP_BYTES) return bad("That file is too large (25 MB maximum).");
    const rawId = form?.get("channelId");
    const channelId = typeof rawId === "string" && rawId ? idSchema.safeParse(rawId) : null;
    if (channelId && !channelId.success) return bad("Invalid website.");
    const newName = typeof form?.get("newName") === "string" ? (form!.get("newName") as string) : undefined;
    const dryRun = form?.get("dryRun") !== "false";

    try {
      const parsed = parseExportZip(new Uint8Array(await file.arrayBuffer()));
      const summary = await importSearchConsole(parsed, { channelId: channelId?.data, newName }, dryRun);
      if (summary.written) {
        await audit("data.imported", { req, actor: g.session, target: `search-console ${summary.periodStart}..${summary.periodEnd}`, meta: { days: summary.days, reports: summary.reports, channel: summary.channel.name } });
      }
      return NextResponse.json(summary);
    } catch (e) {
      if (e instanceof ExportError) throw new ManualError(e.message);
      throw e;
    }
  });
}
