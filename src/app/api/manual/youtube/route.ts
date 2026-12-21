import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { ManualError } from "@/lib/manual/service";
import { MAX_YOUTUBE_BYTES, MAX_YOUTUBE_FILES, YoutubeError, parseYoutubeZips } from "@/lib/youtube/parse";
import { importYoutube } from "@/lib/youtube/store";

export const runtime = "nodejs";

/** POST multipart {files: YouTube Studio export .zip files (Content, Traffic source, Geography), channelId | newName, dryRun}. dryRun=true saves nothing. */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_YOUTUBE_BYTES * MAX_YOUTUBE_FILES + 100_000) return bad("Those files are too large.");
    const form = await req.formData().catch(() => null);
    const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
    if (!files.length) return bad("Choose the YouTube .zip files.");
    if (files.length > MAX_YOUTUBE_FILES) return bad(`Upload at most ${MAX_YOUTUBE_FILES} files at once.`);
    if (files.some((f) => f.size > MAX_YOUTUBE_BYTES)) return bad("A file is too large (8 MB maximum).");
    const rawId = form?.get("channelId");
    const channelId = typeof rawId === "string" && rawId ? idSchema.safeParse(rawId) : null;
    if (channelId && !channelId.success) return bad("Invalid channel.");
    const newName = typeof form?.get("newName") === "string" ? (form!.get("newName") as string) : undefined;
    const dryRun = form?.get("dryRun") !== "false";
    try {
      const parsed = parseYoutubeZips(await Promise.all(files.map(async (f) => ({ name: f.name.slice(0, 80), bytes: new Uint8Array(await f.arrayBuffer()) }))));
      const summary = await importYoutube(parsed, { channelId: channelId?.data, newName }, dryRun);
      if (summary.written) await audit("data.imported", { req, actor: g.session, target: `youtube ${summary.periodStart}..${summary.periodEnd}`, meta: { days: summary.days, videos: summary.videos, files: summary.files.map((f) => f.label), channel: summary.channel.name } });
      return NextResponse.json(summary);
    } catch (e) {
      if (e instanceof YoutubeError) throw new ManualError(e.message);
      throw e;
    }
  });
}
