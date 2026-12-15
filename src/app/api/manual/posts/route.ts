import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { POST_METRIC_FIELDS, dayString, parseDay, parseValues } from "@/lib/manual/fields";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { cleanUrl, deleteManualPost, listManualPosts, saveManualPost } from "@/lib/manual/service";

const postSchema = z.object({
  id: idSchema.optional(),
  channelId: idSchema,
  title: z.string().max(400),
  permalink: z.string().max(2100).optional().nullable(),
  publishedAt: z.string(),
  postType: z.string().max(20).optional().nullable(),
  metrics: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
});

/** GET [?channelId]: posts that were entered by hand (fetched posts are not listed here). */
export async function GET(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const raw = req.nextUrl.searchParams.get("channelId");
    const channelId = raw ? idSchema.safeParse(raw) : null;
    if (channelId && !channelId.success) return bad("Invalid channel.");
    return NextResponse.json({ posts: await listManualPosts(channelId?.data) });
  });
}

async function save(req: NextRequest, creating: boolean) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const body = postSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return bad("Check the values and try again.");
    if (!creating && !body.data.id) return bad("Missing post.");
    const day = parseDay(body.data.publishedAt);
    if (!day.date) return bad(day.error ?? "Invalid date");
    const { values, errors } = parseValues(POST_METRIC_FIELDS, body.data.metrics);
    if (errors.length) return bad(errors[0]);
    const id = await saveManualPost(prisma, {
      id: creating ? undefined : body.data.id,
      channelId: body.data.channelId,
      title: body.data.title,
      permalink: cleanUrl(body.data.permalink),
      publishedAt: new Date(day.date.getTime() + 12 * 3_600_000),
      postType: body.data.postType,
      metrics: values,
    });
    await audit("data.manual_saved", { req, actor: g.session, target: `post:${body.data.title.slice(0, 60)} ${dayString(day.date)}`, meta: { id, created: creating } });
    return NextResponse.json({ ok: true, id }, { status: creating ? 201 : 200 });
  });
}

export const POST = (req: NextRequest) => save(req, true);
export const PUT = (req: NextRequest) => save(req, false);

export async function DELETE(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
    if (!id.success) return bad("Invalid id.");
    await deleteManualPost(prisma, id.data);
    await audit("data.manual_deleted", { req, actor: g.session, target: `post:${id.data}` });
    return NextResponse.json({ ok: true });
  });
}
