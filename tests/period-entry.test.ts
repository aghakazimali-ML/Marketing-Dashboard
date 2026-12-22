import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { SOCIAL_FIELDS, WEBSITE_FIELDS, periodDays, splitPeriod } from "@/lib/manual/fields";
import { ManualError, savePeriod, saveSocialDay } from "@/lib/manual/service";

const D = (s: string) => new Date(`${s}T00:00:00Z`);

describe("weekly and monthly entry", () => {
  it("covers 7 days for a week and the whole calendar month for a month", () => {
    expect(periodDays("week", D("2026-03-02")).map((d) => d.toISOString().slice(0, 10))).toEqual(["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-07", "2026-03-08"]);
    expect(periodDays("month", D("2026-02-14"))).toHaveLength(28);
    expect(periodDays("month", D("2026-02-14"))[0].toISOString().slice(0, 10)).toBe("2026-02-01");
    expect(periodDays("day", D("2026-02-14"))).toHaveLength(1);
  });

  it("splits totals so the days add up exactly, puts followers on the last day and copies averages", () => {
    const parts = splitPeriod(SOCIAL_FIELDS, { impressions: 100, followers: 5000, avgViewDurSec: 42 }, 7);
    expect(parts.reduce((s, p) => s + p.impressions, 0)).toBe(100);
    expect(Math.max(...parts.map((p) => p.impressions)) - Math.min(...parts.map((p) => p.impressions))).toBeLessThanOrEqual(1);
    expect(parts[6].followers).toBe(5000);
    expect(parts.slice(0, 6).every((p) => p.followers === undefined)).toBe(true);
    expect(parts.every((p) => p.avgViewDurSec === 42)).toBe(true);
    expect(splitPeriod(WEBSITE_FIELDS, { bounceRate: 55 }, 3).every((p) => p.bounceRate === 55)).toBe(true);
  });
});

describe("savePeriod", () => {
  beforeEach(async () => {
    await prisma.channelDailyMetric.deleteMany();
    await prisma.channel.deleteMany();
  });

  it("adds a week without touching days outside it, and refuses to replace existing numbers by accident", async () => {
    const ch = await prisma.channel.create({ data: { platform: "FACEBOOK", name: "FB" } });
    await saveSocialDay(prisma, ch.id, D("2026-02-28"), { impressions: 999 }); // outside the week
    const days = periodDays("week", D("2026-03-02"));
    const r = await savePeriod(prisma, "social", ch.id, days, { impressions: 700, followers: 1000 }, false);
    expect(r.days).toBe(7);
    const rows = await prisma.channelDailyMetric.findMany({ orderBy: { date: "asc" } });
    expect(rows).toHaveLength(8);
    expect(rows[0].impressions).toBe(999);
    expect(rows.slice(1).reduce((s, x) => s + (x.impressions ?? 0), 0)).toBe(700);
    expect(rows[7].followers).toBe(1000);

    // The same week again would replace numbers: refused unless asked.
    await expect(savePeriod(prisma, "social", ch.id, days, { impressions: 1 }, false)).rejects.toBeInstanceOf(ManualError);
    expect(await prisma.channelDailyMetric.count()).toBe(8);
    await savePeriod(prisma, "social", ch.id, days, { impressions: 70 }, true);
    expect((await prisma.channelDailyMetric.findMany({ where: { date: { gte: D("2026-03-02") } } })).reduce((s, x) => s + (x.impressions ?? 0), 0)).toBe(70);
  });

  it("fills a field the days do not have yet without a replace", async () => {
    const ch = await prisma.channel.create({ data: { platform: "FACEBOOK", name: "FB2" } });
    const days = periodDays("week", D("2026-03-02"));
    await savePeriod(prisma, "social", ch.id, days, { impressions: 70 }, false);
    await savePeriod(prisma, "social", ch.id, days, { clicks: 14 }, false);
    const rows = await prisma.channelDailyMetric.findMany();
    expect(rows.reduce((s, x) => s + (x.impressions ?? 0), 0)).toBe(70);
    expect(rows.reduce((s, x) => s + (x.clicks ?? 0), 0)).toBe(14);
  });
});

describe("uploading a later file", () => {
  it("adds the new days and leaves everything already stored untouched", async () => {
    const { runImport } = await import("@/lib/manual/import");
    await prisma.channelDailyMetric.deleteMany();
    await prisma.channel.deleteMany();
    await prisma.channel.create({ data: { platform: "LINKEDIN", name: "Page" } });
    const head = "platform,channel,date,followers,impressions\n";
    await runImport("social", `${head}LinkedIn,Page,2026-01-01,100,10\nLinkedIn,Page,2026-01-02,101,20\n`, { dryRun: false, createMissingChannels: false });
    // Three months later: a new file with later days, and a blank impressions cell for one of them.
    await runImport("social", `${head}LinkedIn,Page,2026-04-01,150,30\nLinkedIn,Page,2026-04-02,151,\n`, { dryRun: false, createMissingChannels: false });
    const rows = await prisma.channelDailyMetric.findMany({ orderBy: { date: "asc" } });
    expect(rows.map((r) => [r.followers, r.impressions])).toEqual([[100, 10], [101, 20], [150, 30], [151, null]]);
  });
});

describe("GA4 daily export with bounce rate", () => {
  it("reads sessions, bounce rate (fraction or percent), duration and key events per day, and stores them", async () => {
    const { parseAnalyticsCsv } = await import("@/lib/analytics/parse");
    const { importAnalytics } = await import("@/lib/analytics/store");
    const csv = "# Property: Site\n# Start date: 20260101\n# End date: 20260102\nDate,Sessions,Bounce rate,Average session duration,Key events\n20260101,100,0.5,60,4\n20260102,200,45%,70,6\n";
    const p = parseAnalyticsCsv(csv);
    expect(p.days.map((d) => [d.sessions, d.bounceRate, d.avgSessionDurationSec, d.conversions])).toEqual([[100, 50, 60, 4], [200, 45, 70, 6]]);
    await prisma.websiteDailyMetric.deleteMany();
    await prisma.channel.deleteMany();
    const ch = await prisma.channel.create({ data: { platform: "WEBSITE", name: "Site" } });
    await importAnalytics(p, { channelId: ch.id }, false);
    const rows = await prisma.websiteDailyMetric.findMany({ orderBy: { date: "asc" } });
    expect(rows.map((r) => [r.sessions, r.bounceRate])).toEqual([[100, 50], [200, 45]]);
  });
});

describe("website page range", () => {
  it("trims a range that reaches past the stored website days", async () => {
    const { NextRequest } = await import("next/server");
    const { createSessionToken, hashPassword, SESSION_COOKIE } = await import("@/lib/auth/session");
    const { GET } = await import("@/app/api/platform/route");
    await prisma.auditLog.deleteMany();
    await prisma.teamMember.deleteMany();
    await prisma.dashboardOwner.deleteMany();
    await prisma.websiteDailyMetric.deleteMany();
    await prisma.channel.deleteMany();
    await prisma.dashboardOwner.create({ data: { id: 1, name: "O", email: "own@x.com", passwordHash: await hashPassword("correct-horse-battery") } });
    const cookie = `${SESSION_COOKIE}=${await createSessionToken("own@x.com", "ADMIN", undefined, { sessionVersion: 0 })}`;
    const ch = await prisma.channel.create({ data: { platform: "WEBSITE", name: "Site" } });
    for (const d of ["2026-01-05", "2026-01-06"]) await prisma.websiteDailyMetric.create({ data: { propertyChannelId: ch.id, date: new Date(`${d}T00:00:00Z`), users: 10, sessions: 20, source: "import" } });
    const res = await GET(new NextRequest("http://localhost/api/platform?platform=WEBSITE&preset=custom&from=2025-07-01&to=2026-03-01", { headers: { cookie } }));
    const body = await res.json();
    expect(body.shownRange).toEqual({ from: "2026-01-05", to: "2026-01-06" });
    expect(body.website.current.users).toBe(20);
    const inside = await (await GET(new NextRequest("http://localhost/api/platform?platform=WEBSITE&preset=custom&from=2026-01-05&to=2026-01-06", { headers: { cookie } }))).json();
    expect(inside.shownRange).toBeNull();
  });
});

describe("overview total followers", () => {
  it("is the lifetime count and does not change with the date range", async () => {
    const { NextRequest } = await import("next/server");
    const { createSessionToken, hashPassword, SESSION_COOKIE } = await import("@/lib/auth/session");
    const { GET } = await import("@/app/api/overview/route");
    await prisma.channelDailyMetric.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.teamMember.deleteMany();
    await prisma.dashboardOwner.deleteMany();
    await prisma.channel.deleteMany();
    await prisma.dashboardOwner.create({ data: { id: 1, name: "O", email: "own@x.com", passwordHash: await hashPassword("correct-horse-battery") } });
    const cookie = `${SESSION_COOKIE}=${await createSessionToken("own@x.com", "ADMIN", undefined, { sessionVersion: 0 })}`;
    const ch = await prisma.channel.create({ data: { platform: "FACEBOOK", name: "FB" } });
    for (const [d, f] of [["2026-10-01", 100], ["2026-11-30", 150], ["2026-12-20", 180]] as const) await prisma.channelDailyMetric.create({ data: { channelId: ch.id, date: new Date(`${d}T00:00:00Z`), followers: f, source: "import" } });
    const get = async (from: string, to: string) => (await GET(new NextRequest(`http://localhost/api/overview?preset=custom&from=${from}&to=${to}`, { headers: { cookie } }))).json();
    expect((await get("2026-10-01", "2026-11-30")).totals.followers.value).toBe(180);
    expect((await get("2026-12-15", "2026-12-21")).totals.followers.value).toBe(180);
  });
});

describe("platform data coverage", () => {
  it("trims a range that starts before the first stored day and leaves in-range queries alone", async () => {
    const { trimToCoverage } = await import("@/lib/metrics/coverage");
    await prisma.channelDailyMetric.deleteMany();
    await prisma.channel.deleteMany();
    const ch = await prisma.channel.create({ data: { platform: "LINKEDIN", name: "LI" } });
    for (const d of ["2025-12-20", "2026-06-01", "2026-12-19"]) await prisma.channelDailyMetric.create({ data: { channelId: ch.id, date: new Date(`${d}T00:00:00Z`), impressions: 10, source: "import" } });
    const range = (from: string, to: string) => ({ preset: "custom", start: new Date(2000 + Number(from.slice(2, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8))), end: new Date(2000 + Number(to.slice(2, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8)), 23, 59, 59), label: "x" }) as never;
    expect((await trimToCoverage("LINKEDIN" as never, range("2025-07-01", "2026-12-22"))).shownRange).toEqual({ from: "2025-12-20", to: "2026-12-19" });
    expect((await trimToCoverage("LINKEDIN" as never, range("2026-01-01", "2026-03-01"))).shownRange).toBeNull();
    expect((await trimToCoverage("FACEBOOK" as never, range("2025-07-01", "2026-12-22"))).shownRange).toBeNull();
  });
});
