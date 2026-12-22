import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { SignJWT } from "jose";
import { createSessionToken, hashPassword, SESSION_COOKIE } from "@/lib/auth/session";

// The root layout reads the session from the request cookies; stand in for next/headers here.
let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE && cookieValue ? { value: cookieValue } : undefined) }),
}));

import { getServerUser } from "@/lib/auth/authorization";

beforeEach(async () => {
  cookieValue = undefined;
  await prisma.accessPassword.deleteMany();
  for (const role of ["ADMIN", "ANALYST"] as const) await prisma.accessPassword.create({ data: { role, passwordHash: await hashPassword(`correct-horse-${role}`) } });
});

describe("getServerUser (server-rendered sidebar)", () => {
  it("returns the role that signed in", async () => {
    cookieValue = await createSessionToken("ADMIN");
    expect(await getServerUser()).toEqual({ role: "ADMIN" });
    cookieValue = await createSessionToken("ANALYST");
    expect(await getServerUser()).toEqual({ role: "ANALYST" });
  });

  it("returns null without a cookie, with a garbage cookie, or after the password changed", async () => {
    expect(await getServerUser()).toBeNull();
    cookieValue = "not-a-jwt";
    expect(await getServerUser()).toBeNull();
    cookieValue = await createSessionToken("ADMIN", { sessionVersion: 7 });
    expect(await getServerUser()).toBeNull();
  });

  it("rejects sessions from the former email accounts", async () => {
    cookieValue = await new SignJWT({ sub: "own@x.com", role: "ADMIN", sv: 0 })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h")
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET));
    expect(await getServerUser()).toBeNull();
  });
});
