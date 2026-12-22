import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { ManualError } from "@/lib/manual/service";
import { FacebookError, decodeText, MAX_FACEBOOK_BYTES, MAX_FACEBOOK_FILES, parseFacebookCsvs } from "@/lib/facebook/parse";
import { importFacebook } from "@/lib/facebook/store";

export const runtime = "nodejs";

/** POST multipart {files: Meta Business Suite daily .csv files (one metric each), channelId | newName, dryRun}. dryRun=true saves nothing. */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_FACEBOOK_BYTES * MAX_FACEBOOK_FILES + 100_000) return bad("Those files are too large.");
    const form = await req.formData().catch(() => null);
    const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
    if (!files.length) return bad("Choose the Facebook .csv files.");
    if (files.length > MAX_FACEBOOK_FILES) return bad(`Upload at most ${MAX_FACEBOOK_FILES} files at once.`);
    if (files.some((f) => f.size > MAX_FACEBOOK_BYTES)) return bad("A file is too large (1 MB maximum).");
    const rawId = form?.get("channelId");
    const channelId = typeof rawId === "string" && rawId ? idSchema.safeParse(rawId) : null;
    if (channelId && !channelId.success) return bad("Invalid page.");
    const newName = typeof form?.get("newName") === "string" ? (form!.get("newName") as string) : undefined;
    const platform = form?.get("platform") === "INSTAGRAM" ? "INSTAGRAM" : "FACEBOOK";
    const rawTotal = form?.get("totalFollowers");
    const total = typeof rawTotal === "string" && rawTotal.trim() ? Number(rawTotal.replace(/[, ]/g, "")) : undefined;
    if (total !== undefined && (!Number.isInteger(total) || total < 0 || total > 1_000_000_000)) return bad("Total followers must be a whole number.");
    const dryRun = form?.get("dryRun") !== "false";
    try {
      const parsed = parseFacebookCsvs(await Promise.all(files.map(async (f) => ({ name: f.name.slice(0, 80), text: decodeText(new Uint8Array(await f.arrayBuffer())) }))));
      const summary = await importFacebook(parsed, { channelId: channelId?.data, newName }, dryRun, platform, total);
      if (summary.written) {
        await audit("data.imported", { req, actor: g.session, target: `${platform.toLowerCase()} ${summary.periodStart}..${summary.periodEnd}`, meta: { days: summary.days, files: summary.files.map((f) => f.label), channel: summary.channel.name } });
      }
      return NextResponse.json(summary);
    } catch (e) {
      if (e instanceof FacebookError) throw new ManualError(e.message);
      throw e;
    }
  });
}
