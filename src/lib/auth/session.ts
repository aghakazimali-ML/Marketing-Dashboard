import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { NextResponse } from "next/server";

/** In production the __Host- prefix stops other sites on sibling subdomains from setting or replacing this cookie. */
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-dashboard_session" : "dashboard_session";
/** Tokens issued for the former email accounts lack this audience and are rejected. */
const AUDIENCE = "shared-access";
/** Short-lived access token; active users are silently refreshed up to the absolute limit. */
const ACCESS_TTL_SEC = 60 * 60;
const ABSOLUTE_TTL_SEC = 12 * 60 * 60;
export const REFRESH_AFTER_SEC = 15 * 60;

export type SessionRole = "ADMIN" | "ANALYST";
export type DashboardSession = {
  /** Random per sign-in; used for rate limits. There are no personal accounts. */
  id: string;
  role: SessionRole;
  /** Matches AccessPassword.sessionVersion; a bump revokes all older sessions. */
  sessionVersion: number;
  /** Original sign-in time (seconds) so refreshes cannot extend a session forever. */
  signedInAt: number;
  issuedAt: number;
};

function getSecretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET must be set to a strong random string (16+ characters)."
    );
  }
  return new TextEncoder().encode(secret);
}

export function isAuthConfigured() {
  const secret = process.env.AUTH_SECRET;
  return Boolean(secret && secret.length >= 16);
}

export async function createSessionToken(
  role: SessionRole,
  opts: { sessionVersion?: number; signedInAt?: number; id?: string } = {}
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    sub: opts.id ?? randomUUID(),
    role,
    sv: opts.sessionVersion ?? 0,
    sia: opts.signedInAt ?? now,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + ACCESS_TTL_SEC)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<DashboardSession | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"], audience: AUDIENCE });
    const rawRole = String(payload.role ?? "").toUpperCase();
    if (rawRole !== "ADMIN" && rawRole !== "ANALYST") return null;
    const issuedAt = typeof payload.iat === "number" ? payload.iat : 0;
    const signedInAt = typeof payload.sia === "number" ? payload.sia : issuedAt;
    if (Date.now() / 1000 - signedInAt > ABSOLUTE_TTL_SEC) return null;
    return {
      id: String(payload.sub ?? ""),
      role: rawRole as SessionRole,
      sessionVersion: typeof payload.sv === "number" ? payload.sv : 0,
      signedInAt,
      issuedAt,
    };
  } catch {
    return null;
  }
}

function derivePassword(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derivedKey = await derivePassword(password, salt);
  return `scrypt$${salt.toString("base64url")}$${derivedKey.toString("base64url")}`;
}

export async function verifyPassword(password: string, storedHash: string) {
  const [algorithm, encodedSalt, encodedKey, ...extra] = storedHash.split("$");
  if (algorithm !== "scrypt" || !encodedSalt || !encodedKey || extra.length) {
    return false;
  }

  const salt = Buffer.from(encodedSalt, "base64url");
  const expectedKey = Buffer.from(encodedKey, "base64url");
  if (salt.length !== 16 || expectedKey.length !== 64) return false;

  const actualKey = await derivePassword(password, salt);
  return timingSafeEqual(actualKey, expectedKey);
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ABSOLUTE_TTL_SEC,
  });
}
