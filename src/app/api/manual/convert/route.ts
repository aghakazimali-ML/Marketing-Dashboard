import { NextRequest, NextResponse } from "next/server";
import { bad, guard, respond } from "@/lib/manual/http";
import { MAX_UPLOAD_BYTES, convertUpload } from "@/lib/manual/convert";

export const runtime = "nodejs";

/** POST multipart "file" (.xlsx or text-based .pdf): returns CSV text to review, then check and import. Nothing is stored here. */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_UPLOAD_BYTES + 100_000) return bad("That file is too large (8 MB maximum).");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return bad("Choose a file to upload.");
    const out = await convertUpload(Buffer.from(await file.arrayBuffer()), file.name);
    return NextResponse.json(out);
  });
}
