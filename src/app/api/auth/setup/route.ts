import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isAuthConfigured, hashPassword } from "@/lib/auth/session";
import { getAccess, passwordProblem, safeEqual, startSession } from "@/lib/auth/accounts";
import { audit } from "@/lib/audit";
import { clientIp } from "@/lib/security/client-ip";
import { rateLimit } from "@/lib/security/rate-limit";

const schema = z.object({ setupToken: z.string().min(1).max(256), password: z.string().min(1).max(128) });

export async function GET() {
  try {
    return NextResponse.json({
      setupComplete: Boolean(await getAccess("ADMIN")),
      setupTokenConfigured: Boolean(process.env.SETUP_TOKEN?.trim()),
    });
  } catch {
    return NextResponse.json({ error: "Setup status is unavailable." }, { status: 503 });
  }
}

/** Choose the first admin password. Works once, and only for someone who knows SETUP_TOKEN (SEC-3). */
export async function POST(req: NextRequest) {
  try {
    const expected = process.env.SETUP_TOKEN?.trim();
    if (!isAuthConfigured() || !expected) {
      return NextResponse.json({ error: "Setup is locked. Set SETUP_TOKEN in the server environment, or run `npm run set-password`." }, { status: 503 });
    }
    const limit = rateLimit(`setup:${clientIp(req)}`, 5, 60 * 60_000);
    if (!limit.ok) return NextResponse.json({ error: "Too many setup attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });

    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "Enter the setup token and a password." }, { status: 400 });
    if (await getAccess("ADMIN")) return NextResponse.json({ error: "Setup is already complete." }, { status: 409 });
    if (!safeEqual(body.data.setupToken.trim(), expected)) {
      await audit("setup.completed", { req, success: false, meta: { reason: "bad setup token" } });
      return NextResponse.json({ error: "The setup token is incorrect." }, { status: 403 });
    }
    const problem = passwordProblem(body.data.password);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    // create (not upsert): two simultaneous requests cannot both succeed.
    const access = await prisma.accessPassword.create({ data: { role: "ADMIN", passwordHash: await hashPassword(body.data.password) } });
    const res = NextResponse.json({ ok: true, role: "ADMIN" });
    await startSession(res, access);
    await audit("setup.completed", { req, actor: access });
    return res;
  } catch {
    return NextResponse.json({ error: "Setup is temporarily unavailable." }, { status: 500 });
  }
}
