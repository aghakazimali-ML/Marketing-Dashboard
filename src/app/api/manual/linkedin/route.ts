import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, guard, respond } from "@/lib/manual/http";
import { ManualError } from "@/lib/manual/service";
import { LinkedInError, MAX_LINKEDIN_BYTES, parseLinkedInZip } from "@/lib/linkedin/parse";
import { importLinkedIn } from "@/lib/linkedin/store";

export const runtime = "nodejs";

/** POST multipart {file: zip of LinkedIn .xls exports, names?: JSON {region: page name}, dryRun}. dryRun=true saves nothing. */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_LINKEDIN_BYTES + 100_000) return bad("That file is too large (25 MB maximum).");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return bad("Choose the LinkedIn .zip file.");
    if (file.size > MAX_LINKEDIN_BYTES) return bad("That file is too large (25 MB maximum).");
    let names: Record<string, string> = {};
    const rawNames = form?.get("names");
    if (typeof rawNames === "string" && rawNames) {
      try {
        const v = JSON.parse(rawNames) as unknown;
        if (v && typeof v === "object" && !Array.isArray(v)) names = Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string").map(([k, x]) => [k, x as string]));
      } catch {
        return bad("Invalid page names.");
      }
    }
    const dryRun = form?.get("dryRun") !== "false";
    try {
      const parsed = parseLinkedInZip(new Uint8Array(await file.arrayBuffer()));
      const summary = await importLinkedIn(parsed, names, dryRun);
      if (summary.written) {
        await audit("data.imported", { req, actor: g.session, target: `linkedin ${summary.regions.length} pages`, meta: { pages: summary.regions.map((r) => ({ name: r.channelName, days: r.days, posts: r.posts })) } });
      }
      return NextResponse.json(summary);
    } catch (e) {
      if (e instanceof LinkedInError) throw new ManualError(e.message);
      throw e;
    }
  });
}
