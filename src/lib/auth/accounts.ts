import { timingSafeEqual, createHash } from "node:crypto";
import type { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createSessionToken, hashPassword, setSessionCookie, verifyPassword, type SessionRole } from "@/lib/auth/session";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export type Access = { role: SessionRole; passwordHash: string; sessionVersion: number };

export function getAccess(role: SessionRole): Promise<Access | null> {
  return prisma.accessPassword.findUnique({ where: { role }, select: { role: true, passwordHash: true, sessionVersion: true } });
}

/** Which shared password is this? Every candidate is always checked, so timing does not reveal which one matched. */
export async function matchPassword(password: string, roles: SessionRole[] = ["ADMIN", "ANALYST"]): Promise<Access | null> {
  const rows = await Promise.all(roles.map(getAccess));
  const matches = await Promise.all(rows.map((r) => (r ? verifyPassword(password, r.passwordHash) : false)));
  return rows.find((_, i) => matches[i]) ?? null;
}

export async function startSession(res: NextResponse, access: Pick<Access, "role" | "sessionVersion">, opts: { signedInAt?: number; id?: string } = {}) {
  setSessionCookie(res, await createSessionToken(access.role, { ...opts, sessionVersion: access.sessionVersion }));
}

/** Set a shared password. Everyone signed in with the previous one is signed out. */
export async function setPassword(role: SessionRole, newPassword: string): Promise<Pick<Access, "role" | "sessionVersion">> {
  const passwordHash = await hashPassword(newPassword);
  return prisma.accessPassword.upsert({
    where: { role },
    create: { role, passwordHash },
    update: { passwordHash, sessionVersion: { increment: 1 } },
    select: { role: true, sessionVersion: true },
  });
}

const COMMON = /nets|international|dashboard|marketing|company|password|passwort|admin|team|welcome|letmein|qwerty|asdfgh|analytics|1234567890|12345678|123456/g;

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  // One password guards the whole site, so company names and common words must not make up most of it.
  const rest = password.toLowerCase().replace(COMMON, "");
  if (rest.length < 8 || new Set(password).size < 6) return "That password is too easy to guess. Use several unrelated words or the Generate button.";
  return null;
}

/** Constant-time string comparison (hashes first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export { safeNextPath } from "@/lib/auth/paths";
