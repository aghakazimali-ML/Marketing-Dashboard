import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAuthConfigured } from "@/lib/auth/session";
import { matchPassword, startSession } from "@/lib/auth/accounts";
import { audit } from "@/lib/audit";
import { passwordAttemptsBlocked, passwordFailed } from "@/lib/security/password-attempts";

const loginSchema = z.object({
  password: z.string().min(1).max(128),
  /** Set by the "Are you an admin?" prompt: only the admin password is accepted. */
  admin: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    if (!isAuthConfigured()) {
      return NextResponse.json({ error: "Sign-in is not configured. Set AUTH_SECRET in .env." }, { status: 503 });
    }

    const body = loginSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "Enter the password." }, { status: 400 });

    const blocked = await passwordAttemptsBlocked(req);
    if (blocked) return blocked;

    const access = await matchPassword(body.data.password, body.data.admin ? ["ADMIN"] : undefined);
    if (!access) {
      passwordFailed(req);
      await audit("login.failure", { req, success: false, target: body.data.admin ? "admin prompt" : undefined });
      return NextResponse.json({ error: "That password is not correct." }, { status: 401 });
    }

    const res = NextResponse.json({ ok: true, role: access.role });
    await startSession(res, access);
    await audit("login.success", { req, actor: access });
    return res;
  } catch {
    return NextResponse.json({ error: "Sign-in is temporarily unavailable." }, { status: 500 });
  }
}
