import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { createSessionToken, hashPassword, SESSION_COOKIE } from "@/lib/auth/session";
import { parseCsv } from "@/lib/manual/csv";
import { parseDay, parseNumber, parseValues, SOCIAL_FIELDS } from "@/lib/manual/fields";
import { runImport } from "@/lib/manual/import";
import { saveBreakdown, saveSocialDay, saveWebsiteDay } from "@/lib/manual/service";
import { upsertBreakdowns, upsertChannelDays, upsertWebsiteDays } from "@/lib/sync/store";
import { PUT as putDaily } from "@/app/api/manual/daily/route";
import { POST as postImport } from "@/app/api/manual/import/route";

const D1 = new Date("2026-11-01T00:00:00Z");
const D2 = new Date("2026-11-02T00:00:00Z");

beforeEach(async () => {
  await prisma.postMetrics.deleteMany();
  await prisma.post.deleteMany();
  await prisma.websiteBreakdown.deleteMany();
  await prisma.websiteDailyMetric.deleteMany();
  await prisma.channelDailyMetric.deleteMany();
  await prisma.channel.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.teamMember.deleteMany();
  await prisma.dashboardOwner.deleteMany();
});

describe("parsing", () => {
  it("accepts plain numbers and thousands separators, rejects the rest", () => {
    const f = SOCIAL_FIELDS[0];
    expect(parseNumber("1,200", f).value).toBe(1200);
    expect(parseNumber("", f)).toEqual({});
    expect(parseNumber("12.5", f).error).toMatch(/whole number/);
    expect(parseNumber("-3", f).error).toBeTruthy();
    expect(parseNumber("abc", f).error).toBeTruthy();
    expect(parseNumber("1e3", f).error).toBeTruthy();
    expect(parseNumber(3_000_000_000, f).error).toMatch(/too large/);
    expect(parseValues(SOCIAL_FIELDS, { followers: "10", reach: "", likes: null }).values).toEqual({ followers: 10 });
  });
  it("validates dates strictly", () => {
    expect(parseDay("2026-02-30").error).toBeTruthy();
    expect(parseDay("01/02/2026").error).toBeTruthy();
    expect(parseDay("2999-01-01").error).toMatch(/future/);
    expect(parseDay("2026-11-01").date?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });
  it("reads quoted values, CRLF, a BOM and semicolons", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n').rows).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
    expect(parseCsv("a;b\n1;2\n").rows).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv('a,b\n"open').error).toMatch(/closing quote/);
  });
});

describe("manual entries are protected from fetches", () => {
  it("keeps a manually saved social day and lets a fetch update other days", async () => {
    const ch = await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    await upsertChannelDays(ch.id, "linkedin:test", [{ date: D1, followers: 100, impressions: 50 }]);
    await saveSocialDay(prisma, ch.id, D1, { followers: 111 }); // correct one number by hand
    await upsertChannelDays(ch.id, "linkedin:test", [{ date: D1, followers: 999, impressions: 999 }, { date: D2, followers: 120 }]);
    const d1 = await prisma.channelDailyMetric.findUnique({ where: { channelId_date: { channelId: ch.id, date: D1 } } });
    expect(d1?.source).toBe("manual");
    expect(d1?.followers).toBe(111); // the manual value stays
    expect(d1?.impressions).toBe(50); // fields not typed keep what was fetched earlier
    const d2 = await prisma.channelDailyMetric.findUnique({ where: { channelId_date: { channelId: ch.id, date: D2 } } });
    expect(d2?.followers).toBe(120);
    expect(d2?.source).toBe("linkedin:test");
  });
  it("protects website days and traffic-source rows", async () => {
    const site = await prisma.channel.create({ data: { platform: "WEBSITE", name: "Site" } });
    await saveWebsiteDay(prisma, site.id, D1, { sessions: 500 });
    await saveBreakdown(prisma, site.id, D1, "SOURCE", "Direct", { sessions: 40 });
    await upsertWebsiteDays(site.id, "ga4", [{ date: D1, sessions: 1 }, { date: D2, sessions: 2 }]);
    await upsertBreakdowns(site.id, [
      { date: D1, kind: "SOURCE", key: "Direct", sessions: 1 },
      { date: D1, kind: "SOURCE", key: "Email", sessions: 7 },
    ]);
    expect((await prisma.websiteDailyMetric.findUnique({ where: { propertyChannelId_date: { propertyChannelId: site.id, date: D1 } } }))?.sessions).toBe(500);
    expect((await prisma.websiteDailyMetric.findUnique({ where: { propertyChannelId_date: { propertyChannelId: site.id, date: D2 } } }))?.sessions).toBe(2);
    const rows = await prisma.websiteBreakdown.findMany({ where: { channelId: site.id } });
    expect(rows.find((r) => r.key === "Direct")?.sessions).toBe(40);
    expect(rows.find((r) => r.key === "Email")?.sessions).toBe(7);
  });
  it("refuses numbers on the wrong kind of channel and empty entries", async () => {
    const site = await prisma.channel.create({ data: { platform: "WEBSITE", name: "Site" } });
    const li = await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    await expect(saveSocialDay(prisma, site.id, D1, { followers: 1 })).rejects.toThrow(/social channel/);
    await expect(saveWebsiteDay(prisma, li.id, D1, { sessions: 1 })).rejects.toThrow(/website/);
    await expect(saveSocialDay(prisma, li.id, D1, {})).rejects.toThrow(/at least one number/);
  });
});

describe("CSV import", () => {
  const HEADER = "platform,channel,date,followers,impressions\n";
  it("is all-or-nothing: one bad row saves nothing and the error names the line", async () => {
    await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    const r = await runImport("social", `${HEADER}LINKEDIN,Page,2026-11-01,10,20\nLINKEDIN,Page,2026-11-02,abc,5\nTWITTER,Page,2026-11-03,1,1\n`, { dryRun: false, createMissingChannels: false });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4]);
    expect(await prisma.channelDailyMetric.count()).toBe(0);
  });
  it("previews without saving, then imports and can create missing channels", async () => {
    const csv = `${HEADER}LinkedIn,New page,2026-11-01,10,20\nLinkedIn,New page,2026-11-02,12,25\n`;
    const missing = await runImport("social", csv, { dryRun: true, createMissingChannels: false });
    expect(missing.ok).toBe(false);
    expect(missing.errors[0].message).toMatch(/was not found/);
    const preview = await runImport("social", csv, { dryRun: true, createMissingChannels: true });
    expect(preview).toMatchObject({ ok: true, rows: 2, channelsToCreate: [{ platform: "LINKEDIN", name: "New page" }] });
    expect(await prisma.channel.count()).toBe(0);
    const done = await runImport("social", csv, { dryRun: false, createMissingChannels: true });
    expect(done.written).toBe(2);
    expect(await prisma.channelDailyMetric.count({ where: { source: "manual" } })).toBe(2);
  });
  it("imports website days, traffic sources and posts; posts are not duplicated on re-import; bad links are refused", async () => {
    await prisma.channel.create({ data: { platform: "WEBSITE", name: "Site" } });
    await prisma.channel.create({ data: { platform: "FACEBOOK", name: "FB" } });
    expect((await runImport("website", "channel,date,users,sessions,bounce rate\nSite,2026-11-01,5,9,41.5\n", { dryRun: false, createMissingChannels: false })).written).toBe(1);
    expect((await runImport("breakdown", "channel,date,type,name,sessions\nSite,2026-11-01,source,Organic Search,7\nSite,2026-11-01,landing page,/pricing,3\n", { dryRun: false, createMissingChannels: false })).written).toBe(2);
    const posts = "platform,channel,date,title,url,likes,views\nFACEBOOK,FB,2026-11-01,Launch day,https://example.com/p,5,100\n";
    await runImport("posts", posts, { dryRun: false, createMissingChannels: false });
    await runImport("posts", posts, { dryRun: false, createMissingChannels: false });
    expect(await prisma.post.count()).toBe(1);
    const bad = await runImport("posts", "platform,channel,date,title,url\nFACEBOOK,FB,2026-11-01,X,javascript:alert(1)\n", { dryRun: true, createMissingChannels: false });
    expect(bad.ok).toBe(false);
    expect(bad.errors[0].message).toMatch(/http/);
    expect((await prisma.websiteBreakdown.findMany({ where: { kind: "LANDING_PAGE" } }))[0]?.key).toBe("/pricing");
  });
  it("reports a missing column clearly", async () => {
    const r = await runImport("social", "channel,date,followers\nPage,2026-11-01,5\n", { dryRun: true, createMissingChannels: false });
    expect(r.errors[0].message).toMatch(/Missing column: platform/);
  });
});

describe("manual API access", () => {
  async function cookieFor(role: "ADMIN" | "ANALYST") {
    await prisma.dashboardOwner.create({ data: { id: 1, name: "O", email: "own@x.com", passwordHash: await hashPassword("correct-horse-battery") } });
    if (role === "ADMIN") return `${SESSION_COOKIE}=${await createSessionToken("own@x.com", "ADMIN", undefined, { sessionVersion: 0 })}`;
    const m = await prisma.teamMember.create({ data: { name: "A", email: "an@x.com", role: "ANALYST", passwordHash: await hashPassword("correct-horse-battery"), isActive: true } });
    return `${SESSION_COOKIE}=${await createSessionToken("an@x.com", "ANALYST", m.id, { sessionVersion: m.sessionVersion })}`;
  }
  const req = (cookie: string | null, body: unknown, url = "http://localhost/api/manual/daily") =>
    new NextRequest(url, { method: "PUT", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

  it("needs a signed-in administrator", async () => {
    const li = await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    const body = { kind: "social", channelId: li.id, date: "2026-11-01", values: { followers: 5 } };
    expect((await putDaily(req(null, body))).status).toBe(401);
    expect((await putDaily(req(await cookieFor("ANALYST"), body))).status).toBe(403);
  });
  it("saves a day for an administrator, records an audit event and reports bad input as 400", async () => {
    const cookie = await cookieFor("ADMIN");
    const li = await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    const ok = await putDaily(req(cookie, { kind: "social", channelId: li.id, date: "2026-11-01", values: { followers: "1,500", reach: "" } }));
    expect(ok.status).toBe(200);
    const row = await prisma.channelDailyMetric.findFirst({ where: { channelId: li.id } });
    expect(row).toMatchObject({ followers: 1500, reach: null, source: "manual" });
    expect(await prisma.auditLog.count({ where: { action: "data.manual_saved" } })).toBe(1);
    expect((await putDaily(req(cookie, { kind: "social", channelId: li.id, date: "2999-01-01", values: { followers: 1 } }))).status).toBe(400);
    expect((await putDaily(req(cookie, { kind: "social", channelId: li.id, date: "2026-11-01", values: { followers: "-4" } }))).status).toBe(400);
    const imp = await postImport(new NextRequest("http://localhost/api/manual/import", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ kind: "social", csv: "platform,channel,date,followers\nLINKEDIN,Page,2026-11-05,9\n", dryRun: false }) }));
    expect((await imp.json()).written).toBe(1);
  });
});
