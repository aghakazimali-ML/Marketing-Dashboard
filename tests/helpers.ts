import { prisma } from "@/lib/db";
import { createSessionToken, hashPassword, SESSION_COOKIE } from "@/lib/auth/session";

/** Store a shared password for the role and return a signed-in Cookie header for it. */
export async function signedInCookie(role: "ADMIN" | "ANALYST" = "ADMIN") {
  await prisma.accessPassword.upsert({ where: { role }, create: { role, passwordHash: await hashPassword(`correct-horse-${role}`) }, update: { sessionVersion: 0 } });
  return `${SESSION_COOKIE}=${await createSessionToken(role, { sessionVersion: 0 })}`;
}
