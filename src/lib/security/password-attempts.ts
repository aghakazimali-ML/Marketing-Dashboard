import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { clientIp } from "@/lib/security/client-ip";
import { isLimited, rateLimit, recordFailure } from "@/lib/security/rate-limit";

const WINDOW = 15 * 60_000;
const MAX_FAILURES = 20;
/** Bounds hashing work; generous because a whole office can share one address. */
const MAX_ATTEMPTS = 150;

const failKey = (req: NextRequest) => `password-fail:${clientIp(req)}`;

export function tooManyAttempts(retryAfterSec = WINDOW / 1000) {
  return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSec) } });
}

/**
 * Lockout per address. Failures are also counted from the audit log, because on serverless hosting
 * each instance has its own memory and would otherwise allow a fresh set of guesses.
 */
export async function passwordAttemptsBlocked(req: NextRequest): Promise<NextResponse | null> {
  const ip = clientIp(req);
  const attempts = rateLimit(`password-try:${ip}`, MAX_ATTEMPTS, WINDOW);
  if (!attempts.ok) return tooManyAttempts(attempts.retryAfterSec);
  const local = isLimited(failKey(req), MAX_FAILURES);
  if (!local.ok) return tooManyAttempts(local.retryAfterSec);
  const failures = await prisma.auditLog.count({
    where: { action: "login.failure", ip, createdAt: { gt: new Date(Date.now() - WINDOW) } },
  });
  return failures >= MAX_FAILURES ? tooManyAttempts() : null;
}

/** The caller must also write a "login.failure" audit record. */
export function passwordFailed(req: NextRequest) {
  recordFailure(failKey(req), WINDOW);
}
