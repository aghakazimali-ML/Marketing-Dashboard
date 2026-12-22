import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { PERIODS, SOCIAL_FIELDS, WEBSITE_FIELDS, dayString, parseDay, parseValues, periodDays } from "@/lib/manual/fields";
import { bad, guard, idSchema, respond } from "@/lib/manual/http";
import { deleteDay, getDay, listRecentDays, requireChannel, savePeriod, saveSocialDay, saveWebsiteDay } from "@/lib/manual/service";

const kindSchema = z.enum(["social", "website"]);
const putSchema = z.object({
  kind: kindSchema,
  channelId: idSchema,
  date: z.string(),
  values: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  period: z.enum(PERIODS).optional(),
  overwrite: z.boolean().optional(),
});

/** GET ?kind&channelId[&date]: one stored day (with where it came from) or the most recent days. */
export async function GET(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const sp = req.nextUrl.searchParams;
    const kind = kindSchema.safeParse(sp.get("kind"));
    const channelId = idSchema.safeParse(sp.get("channelId"));
    if (!kind.success || !channelId.success) return bad("Choose a channel.");
    const rawDate = sp.get("date");
    if (rawDate) {
      const d = parseDay(rawDate);
      if (!d.date) return bad(d.error ?? "Invalid date");
      return NextResponse.json({ row: await getDay(kind.data, channelId.data, d.date) });
    }
    return NextResponse.json({ rows: await listRecentDays(kind.data, channelId.data) });
  });
}

/** PUT: save one day. Numbers left blank keep their stored value; the day becomes "manual" and fetches stop touching it. */
export async function PUT(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const body = putSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return bad("Check the values and try again.");
    const d = parseDay(body.data.date);
    if (!d.date) return bad(d.error ?? "Invalid date");
    const { values, errors } = parseValues(body.data.kind === "social" ? SOCIAL_FIELDS : WEBSITE_FIELDS, body.data.values);
    if (errors.length) return bad(errors[0]);
    const ch = await requireChannel(prisma, body.data.channelId, body.data.kind);
    const period = body.data.period ?? "day";
    if (period !== "day") {
      const days = periodDays(period, d.date);
      if (days[days.length - 1].getTime() > Date.now()) return bad(`That ${period} is not over yet. Choose a ${period} that has finished.`);
      const r = await savePeriod(prisma, body.data.kind, ch.id, days, values, Boolean(body.data.overwrite));
      await audit("data.manual_saved", { req, actor: g.session, target: `${ch.name} ${dayString(days[0])}..${dayString(days[days.length - 1])}`, meta: { kind: body.data.kind, period, fields: r.fields } });
      return NextResponse.json({ ok: true, ...r });
    }
    if (body.data.kind === "social") await saveSocialDay(prisma, ch.id, d.date, values);
    else await saveWebsiteDay(prisma, ch.id, d.date, values);
    await audit("data.manual_saved", { req, actor: g.session, target: `${ch.name} ${dayString(d.date)}`, meta: { kind: body.data.kind, fields: Object.keys(values) } });
    return NextResponse.json({ ok: true });
  });
}

/** DELETE ?kind&channelId&date: remove a stored day (a fetched day reappears on the next fetch if it is within the lookback window). */
export async function DELETE(req: NextRequest) {
  const g = await guard(req);
  if (!g.ok) return g.response;
  return respond(async () => {
    const sp = req.nextUrl.searchParams;
    const kind = kindSchema.safeParse(sp.get("kind"));
    const channelId = idSchema.safeParse(sp.get("channelId"));
    const d = parseDay(sp.get("date"));
    if (!kind.success || !channelId.success || !d.date) return bad("Choose a channel and a date.");
    const ch = await requireChannel(prisma, channelId.data, kind.data);
    await deleteDay(prisma, kind.data, ch.id, d.date);
    await audit("data.manual_deleted", { req, actor: g.session, target: `${ch.name} ${dayString(d.date)}`, meta: { kind: kind.data } });
    return NextResponse.json({ ok: true });
  });
}
