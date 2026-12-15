import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { BREAKDOWN_FIELDS, BREAKDOWN_KINDS, dayString, parseDay, parseValues } from "@/lib/manual/fields";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { cleanKey, deleteBreakdown, listBreakdowns, requireChannel, saveBreakdown } from "@/lib/manual/service";

const putSchema = z.object({
  channelId: idSchema,
  date: z.string(),
  type: z.enum(BREAKDOWN_KINDS),
  key: z.string().max(600),
  values: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
});

/** GET ?channelId&date: traffic-source and landing-page rows stored for that website day. */
export async function GET(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const channelId = idSchema.safeParse(req.nextUrl.searchParams.get("channelId"));
    const d = parseDay(req.nextUrl.searchParams.get("date"));
    if (!channelId.success || !d.date) return bad("Choose a website and a date.");
    return NextResponse.json({ rows: await listBreakdowns(channelId.data, d.date) });
  });
}

export async function PUT(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const body = putSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return bad("Check the values and try again.");
    const d = parseDay(body.data.date);
    if (!d.date) return bad(d.error ?? "Invalid date");
    const { values, errors } = parseValues(BREAKDOWN_FIELDS, body.data.values);
    if (errors.length) return bad(errors[0]);
    const key = cleanKey(body.data.key);
    const ch = await requireChannel(prisma, body.data.channelId, "website");
    await saveBreakdown(prisma, ch.id, d.date, body.data.type, key, values);
    await audit("data.manual_saved", { req, actor: g.session, target: `${ch.name} ${dayString(d.date)} ${body.data.type}`, meta: { key } });
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
    if (!id.success) return bad("Invalid id.");
    await deleteBreakdown(prisma, id.data);
    await audit("data.manual_deleted", { req, actor: g.session, target: `breakdown:${id.data}` });
    return NextResponse.json({ ok: true });
  });
}
