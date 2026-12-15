import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { rateLimit } from "@/lib/security/rate-limit";
import { ManualError } from "@/lib/manual/service";

/** Channel and record ids are cuids. */
export const idSchema = z.string().regex(/^[a-z0-9]{10,40}$/i, "Invalid id");

/** Admin-only, rate limited. Returns the session to act as, or the response to send. */
export async function guard(req: NextRequest, perMinute = 120) {
  const access = await requireAdmin(req);
  if (!access.ok) return { ok: false as const, response: access.response };
  const limit = rateLimit(`manual:${access.session.email}`, perMinute, 60_000);
  if (!limit.ok) {
    return { ok: false as const, response: NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }) };
  }
  return { ok: true as const, session: access.session };
}

/** Turn a ManualError into a 400 with its message; anything else is a generic 500 (details stay in the log). */
export async function respond(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ManualError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[manual]", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

export const bad = (message: string) => NextResponse.json({ error: message }, { status: 400 });
