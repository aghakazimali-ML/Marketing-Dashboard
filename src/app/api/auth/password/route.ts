import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/authorization";
import { matchPassword, passwordProblem, setPassword, startSession } from "@/lib/auth/accounts";
import { audit } from "@/lib/audit";
import { passwordAttemptsBlocked, passwordFailed } from "@/lib/security/password-attempts";

const schema = z.object({
  role: z.enum(["ADMIN", "ANALYST"]),
  adminPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128),
});

/** When each password was last changed (never the password or its hash). */
export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const rows = await prisma.accessPassword.findMany({ select: { role: true, updatedAt: true } });
  const at = (role: string) => rows.find((r) => r.role === role)?.updatedAt ?? null;
  return NextResponse.json({ ADMIN: at("ADMIN"), ANALYST: at("ANALYST") });
}

/** Change a shared password. Everyone using the old one is signed out; the admin making the change stays signed in. */
export async function POST(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Enter the current admin password and the new password." }, { status: 400 });
  const { role, adminPassword, newPassword } = body.data;

  const blocked = await passwordAttemptsBlocked(req);
  if (blocked) return blocked;

  if (!(await matchPassword(adminPassword, ["ADMIN"]))) {
    passwordFailed(req);
    await audit("login.failure", { req, actor: access.session, success: false, target: "password change" });
    return NextResponse.json({ error: "The current admin password is incorrect." }, { status: 403 });
  }

  const problem = passwordProblem(newPassword);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (await matchPassword(newPassword)) {
    return NextResponse.json({ error: "Choose a password that is not already in use here. The team and admin passwords must be different." }, { status: 400 });
  }

  const updated = await setPassword(role, newPassword);
  const res = NextResponse.json({ ok: true });
  if (role === "ADMIN") await startSession(res, updated, access.session);
  await audit("password.changed", { req, actor: access.session, target: role === "ADMIN" ? "admin password" : "team password" });
  return res;
}
