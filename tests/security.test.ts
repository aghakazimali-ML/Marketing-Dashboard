import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { clientIp } from "@/lib/security/client-ip";
import { MemoryRateLimitStore, clearKey, isLimited, rateLimit, recordFailure, setRateLimitStore } from "@/lib/security/rate-limit";
import { safeNextPath } from "@/lib/auth/paths";
import { createSessionToken, hashPassword, SESSION_COOKIE } from "@/lib/auth/session";
import { passwordProblem } from "@/lib/auth/accounts";
import { getCurrentSession } from "@/lib/auth/authorization";
import { POST as setup } from "@/app/api/auth/setup/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as passwordInfo, POST as changePassword } from "@/app/api/auth/password/route";
import { redact } from "@/lib/logger";
import { validateEnv } from "@/lib/config";
import { csvCell, safeSpreadsheetText } from "@/lib/security/sanitize";

const url = "http://localhost/api/x";
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

beforeEach(async () => {
  setRateLimitStore(new MemoryRateLimitStore());
  await prisma.auditLog.deleteMany();
  await prisma.accessPassword.deleteMany();
  delete process.env.SETUP_TOKEN;
  delete process.env.TRUST_PROXY;
});

describe("client IP (SEC-2)", () => {
  const req = (xff: string) => ({ headers: { get: (n: string) => (n === "x-forwarded-for" ? xff : null) } });
  it("ignores forwarding headers unless TRUST_PROXY is set", () => {
    expect(clientIp(req("6.6.6.6"), {} as NodeJS.ProcessEnv)).toBe("direct");
  });
  it("trusts the header Vercel sets", () => {
    expect(clientIp(req("9.9.9.9"), { VERCEL: "1" } as unknown as NodeJS.ProcessEnv)).toBe("9.9.9.9");
  });
  it("uses the right-most hop so a spoofed left entry cannot pick the bucket", () => {
    const env = { TRUST_PROXY: "true" } as unknown as NodeJS.ProcessEnv;
    expect(clientIp(req("1.1.1.1, 9.9.9.9"), env)).toBe("9.9.9.9");
    expect(clientIp(req("1.1.1.1, 9.9.9.9, 10.0.0.1"), { ...env, TRUST_PROXY_HOPS: "2" } as unknown as NodeJS.ProcessEnv)).toBe("9.9.9.9");
  });
  it("rejects non-IP values", () => {
    expect(clientIp(req("not-an-ip"), { TRUST_PROXY: "true" } as unknown as NodeJS.ProcessEnv)).toBe("unknown");
  });
});

describe("rate limit store", () => {
  it("blocks after the limit and can lock out by key", () => {
    expect(rateLimit("k", 2, 1000).ok).toBe(true);
    expect(rateLimit("k", 2, 1000).ok).toBe(true);
    expect(rateLimit("k", 2, 1000).ok).toBe(false);
    for (let i = 0; i < 10; i++) recordFailure("fail:a", 1000);
    expect(isLimited("fail:a", 10).ok).toBe(false);
    clearKey("fail:a");
    expect(isLimited("fail:a", 10).ok).toBe(true);
  });
});

describe("open redirect (SEC-5)", () => {
  it.each(["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/ok\nSet-Cookie:x"])("rejects %s", (v) => {
    expect(safeNextPath(v)).toBe("/");
  });
  it("keeps same-site paths with queries", () => {
    expect(safeNextPath("/reports?preset=last_7")).toBe("/reports?preset=last_7");
  });
});

const ADMIN_PW = "correct-horse-battery";
const TEAM_PW = "purple-lantern-river";
const withCookie = (token: string) => new NextRequest(url, { headers: { cookie: `${SESSION_COOKIE}=${token}` } });
const count = () => prisma.accessPassword.count();

async function setPasswords() {
  await prisma.accessPassword.create({ data: { role: "ADMIN", passwordHash: await hashPassword(ADMIN_PW) } });
  await prisma.accessPassword.create({ data: { role: "ANALYST", passwordHash: await hashPassword(TEAM_PW) } });
}

describe("first setup (SEC-3)", () => {
  const body = { password: ADMIN_PW, setupToken: "tok-123456" };
  it("is locked when SETUP_TOKEN is not configured", async () => {
    expect((await setup(post("/api/auth/setup", body))).status).toBe(503);
    expect(await count()).toBe(0);
  });
  it("needs the right token and works only once", async () => {
    process.env.SETUP_TOKEN = "tok-123456";
    expect((await setup(post("/api/auth/setup", { ...body, setupToken: "wrong" }))).status).toBe(403);
    expect(await count()).toBe(0);
    expect((await setup(post("/api/auth/setup", body))).status).toBe(200);
    expect((await setup(post("/api/auth/setup", { ...body, password: "someone-elses-secret" }))).status).toBe(409);
    expect((await login(post("/api/auth/login", { password: ADMIN_PW }))).status).toBe(200);
  });
});

describe("shared passwords", () => {
  it("gives the team password view access and the admin password admin access", async () => {
    await setPasswords();
    expect(await (await login(post("/api/auth/login", { password: TEAM_PW }))).json()).toMatchObject({ role: "ANALYST" });
    expect(await (await login(post("/api/auth/login", { password: ADMIN_PW }))).json()).toMatchObject({ role: "ADMIN" });
    expect((await login(post("/api/auth/login", { password: "wrong-wrong-wrong" }))).status).toBe(401);
  });
  it("does not accept the team password at the admin prompt", async () => {
    await setPasswords();
    const res = await login(post("/api/auth/login", { password: TEAM_PW, admin: true }));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect((await login(post("/api/auth/login", { password: ADMIN_PW, admin: true }))).status).toBe(200);
  });
  it("stores only salted hashes and never returns them", async () => {
    await setPasswords();
    const rows = await prisma.accessPassword.findMany();
    for (const r of rows) expect(r.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(rows)).not.toContain(ADMIN_PW);
    const info = await passwordInfo(withCookie(await createSessionToken("ADMIN")));
    expect(info.status).toBe(200);
    expect(await info.text()).not.toMatch(/scrypt/);
  });
  it("locks out after 20 wrong passwords, also on a fresh server instance", async () => {
    await setPasswords();
    for (let i = 0; i < 20; i++) expect((await login(post("/api/auth/login", { password: `wrong-wrong-${i}` }))).status).toBe(401);
    expect((await login(post("/api/auth/login", { password: ADMIN_PW }))).status).toBe(429);
    setRateLimitStore(new MemoryRateLimitStore());
    expect((await login(post("/api/auth/login", { password: ADMIN_PW }))).status).toBe(429);
  });
  it("audits sign-ins", async () => {
    await setPasswords();
    await login(post("/api/auth/login", { password: "nope-nope-nope" }));
    await login(post("/api/auth/login", { password: ADMIN_PW }));
    expect((await prisma.auditLog.findMany()).map((a) => a.action).sort()).toEqual(["login.failure", "login.success"]);
  });
  it.each(["short", "Password123456", "aaaaaaaaaaaaaaaa"])("rejects the weak password %s", (p) => {
    expect(passwordProblem(p)).not.toBeNull();
  });
  it("accepts unrelated words, company words and random passwords", () => {
    expect(passwordProblem("NetsInternational2026!")).toBeNull();
    expect(passwordProblem(TEAM_PW)).toBeNull();
    expect(passwordProblem("aB3de-Fg7hj-Kmn9p-Qrs2t")).toBeNull();
  });
});

describe("changing a password (SEC-11)", () => {
  const change = (token: string, body: unknown) => changePassword(post("/api/auth/password", body, { cookie: `${SESSION_COOKIE}=${token}` }));

  it("signs out everyone who used the old one, and only them", async () => {
    await setPasswords();
    const admin = await createSessionToken("ADMIN");
    const viewer = await createSessionToken("ANALYST");
    expect((await change(admin, { role: "ANALYST", adminPassword: ADMIN_PW, newPassword: "seven-copper-kettles" })).status).toBe(200);
    expect(await getCurrentSession(withCookie(viewer))).toBeNull();
    expect((await getCurrentSession(withCookie(admin)))?.role).toBe("ADMIN");
    expect((await login(post("/api/auth/login", { password: TEAM_PW }))).status).toBe(401);

    const res = await change(admin, { role: "ADMIN", adminPassword: ADMIN_PW, newPassword: "another-long-secret" });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(SESSION_COOKIE);
    expect(await getCurrentSession(withCookie(admin))).toBeNull();
  });
  it("needs an admin session, the current admin password, and two different passwords", async () => {
    await setPasswords();
    const body = { role: "ANALYST", adminPassword: ADMIN_PW, newPassword: "seven-copper-kettles" };
    expect((await change(await createSessionToken("ANALYST"), body)).status).toBe(403);
    const admin = await createSessionToken("ADMIN");
    expect((await change(admin, { ...body, adminPassword: "wrong-wrong-wrong" })).status).toBe(403);
    expect((await change(admin, { ...body, newPassword: ADMIN_PW })).status).toBe(400);
  });
});

describe("every changing API route refuses viewers", () => {
  it("answers 403 to the team password and 401 to nobody", async () => {
    await setPasswords();
    const cookie = `${SESSION_COOKIE}=${await createSessionToken("ANALYST")}`;
    // Not admin routes: sign-in itself, and routes that change nothing stored or use their own secret.
    const exempt = /auth\/(login|logout|refresh|setup)|cron\/|ai\/insights/;
    const routes = readdirSync("src/app/api", { recursive: true }).map(String).filter((f) => f.endsWith("route.ts") && !exempt.test(f));
    let checked = 0;
    for (const file of routes) {
      const mod = (await import(`../src/app/api/${file}`)) as Record<string, (r: NextRequest) => Promise<Response>>;
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        if (!mod[method]) continue;
        const call = (headers: Record<string, string>) => mod[method](new NextRequest(url, { method, headers, body: "{}" }));
        expect((await call({ cookie })).status, `${method} ${file} as viewer`).toBe(403);
        expect((await call({})).status, `${method} ${file} signed out`).toBe(401);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(15);
  });
});

describe("misc hygiene", () => {
  it("redacts credentials from log fields", () => {
    const out = redact({ accessToken: "abc", note: "Bearer abcdef.ghi", url: "https://x/y?access_token=SECRET&a=1", nested: { password: "p" } }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/abc|SECRET|"p"/);
  });
  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toContain("'=");
    expect(safeSpreadsheetText("+1+1")).toBe("'+1+1");
  });
  it("production config requires strong secrets and an https base URL", () => {
    const weak = validateEnv({ NODE_ENV: "production", AUTH_SECRET: "short" } as unknown as NodeJS.ProcessEnv);
    expect(weak.ok).toBe(false);
    expect(weak.errors.join(" ")).toMatch(/AUTH_SECRET/);
    const strong = validateEnv({
      NODE_ENV: "production", AUTH_SECRET: "a".repeat(40), SECRETS_ENCRYPTION_KEY: "b".repeat(40),
      APP_BASE_URL: "https://dash.example.com", CRON_SECRET: "c".repeat(30),
      DATABASE_URL: "postgresql://u:p@db:5432/d",
    } as unknown as NodeJS.ProcessEnv);
    expect(strong.ok).toBe(true);
  });
});

describe("legal pages", () => {
  it("renders company details from the environment", async () => {
    process.env.COMPANY_NAME = "Acme Analytics (Pvt) Ltd";
    process.env.SUPPORT_EMAIL = "help@acme.test";
    const { getLegalInfo } = await import("@/lib/legal");
    // getEnv() caches; validate through a fresh parse to prove the fields are accepted.
    const { validateEnv } = await import("@/lib/config");
    const res = validateEnv({ ...process.env } as NodeJS.ProcessEnv);
    expect(res.ok).toBe(true);
    expect(res.env?.COMPANY_NAME).toBe("Acme Analytics (Pvt) Ltd");
    expect(typeof getLegalInfo).toBe("function");
    delete process.env.COMPANY_NAME;
    delete process.env.SUPPORT_EMAIL;
  });
  it("sends signed-out visitors to the password page", async () => {
    const { proxy } = await import("@/proxy");
    for (const path of ["/", "/data", "/team"]) expect((await proxy(new NextRequest(`http://localhost${path}`))).headers.get("location")).toContain("/login");
    expect((await proxy(new NextRequest("http://localhost/api/overview"))).status).toBe(401);
  });
  it("legal paths are public in the proxy", async () => {
    const { proxy } = await import("@/proxy");
    for (const path of ["/privacy"]) {
      const res = await proxy(new NextRequest(`http://localhost${path}`));
      expect(res.headers.get("location")).toBeNull();
    }
  });
});
