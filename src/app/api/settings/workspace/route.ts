import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/authorization";

const schema = z.object({
  reportFrequency: z.enum(["NONE", "WEEKLY", "MONTHLY"]).optional(),
  reportRecipients: z.array(z.email().max(254)).max(20).optional(),
});

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const row = await prisma.workspace.findUnique({ where: { id: 1 } });
  return NextResponse.json({
    reportFrequency: row?.reportFrequency ?? "NONE",
    reportRecipients: (row?.reportRecipients ?? "").split(",").filter(Boolean),
    lastReportAt: row?.lastReportAt ?? null,
  });
}

export async function PUT(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Check the values and try again." }, { status: 400 });

  const { reportFrequency, reportRecipients } = body.data;
  const data = {
    ...(reportFrequency ? { reportFrequency } : {}),
    ...(reportRecipients ? { reportRecipients: reportRecipients.map((e) => e.toLowerCase()).join(",") || null } : {}),
  };
  await prisma.workspace.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  return NextResponse.json({ ok: true });
}
