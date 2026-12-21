import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AnalyticsError, parseAnalyticsCsv } from "@/lib/analytics/parse";
import { getStats, importAnalytics } from "@/lib/analytics/store";

const HEAD = "# ----------------------------------------\n# Reports snapshot\n# Account: A\n# Property: x.test\n# ----------------------------------------\n#  \n";
const P = "# Start date: 20260101\n# End date: 20260104\n";
const CSV =
  HEAD + P + "Bounce rate\n0.5687\n\n" + P +
  "Nth day,Active users\n0000,10\n0001,20\n0002,30\n0003,40\n\n" + P +
  "Nth day,New users\n0000,5\n0001,6\n0002,7\n0003,8\n\n" + P +
  "Nth day,Total revenue\n0000,0\n\n" + P +
  "Session primary channel group (Default Channel Group),Sessions\nDirect,60\nOrganic Search,40\n\n" + P +
  'Page title and screen class,Views\n"Home, NETS",50\nJobs,30\n\n' + P +
  "Date,Week 0,Week 1\nNov 8 - Nov 14,9,-1\n\n";

beforeEach(async () => {
  await prisma.websitePeriodStat.deleteMany();
  await prisma.websiteDailyMetric.deleteMany();
  await prisma.channel.deleteMany();
});

describe("GA4 reports snapshot", () => {
  it("maps Nth day to dates and reads period tables", () => {
    const p = parseAnalyticsCsv(CSV);
    expect(p.property).toBe("x.test");
    expect(p.days.map((d) => d.date.toISOString().slice(0, 10))).toEqual(["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]);
    expect(p.days[3]).toMatchObject({ users: 40, newUsers: 8 });
    expect(p.stats.BOUNCE_RATE).toEqual([{ key: "overall", value: 56.87 }]);
    expect(p.stats.VIEWS_BY_PAGE?.map((r) => r.key)).toEqual(["Home, NETS", "Jobs"]);
    expect(p.warnings.join(" ")).toMatch(/Not stored/);
  });
  it("reads the fuller Pages and Events reports with their extra columns", () => {
    const hdr = "# Pages and screens: Page title and screen class\n# Property: x.test\n# ----\n#\n# All Users\n" + P;
    const pages = parseAnalyticsCsv(hdr + "Page title and screen class,Views,Active users,Online active user views,Average online active user engagement time,Event count,Key events,Total revenue\nHome,100,60,1.6,30.5,300,7,0\nJobs,50,40,1.2,12,90,2,0\n");
    expect(pages.days).toHaveLength(0);
    expect(pages.stats.VIEWS_BY_PAGE).toEqual([{ key: "Home", value: 100 }, { key: "Jobs", value: 50 }]);
    expect(pages.stats.PAGE_USERS?.[0]).toEqual({ key: "Home", value: 60 });
    expect(pages.stats.PAGE_KEY_EVENTS?.[1]).toEqual({ key: "Jobs", value: 2 });
    expect(pages.stats.PAGE_ENGAGEMENT_SEC?.[0].value).toBe(30.5);
    const ev = parseAnalyticsCsv(hdr + "Event name,Event count,Total users,Event count per active user,Total revenue\npage_view,127,66,1.9,0\n");
    expect(ev.stats.EVENT_COUNT).toEqual([{ key: "page_view", value: 127 }]);
    expect(ev.stats.EVENT_USERS).toEqual([{ key: "page_view", value: 66 }]);
  });
  it("refuses other files and bad values", () => {
    expect(() => parseAnalyticsCsv("a,b\n1,2\n")).toThrow(AnalyticsError);
    expect(() => parseAnalyticsCsv(CSV.replace("0003,40", "0009,40"))).toThrow(/past the end/);
    expect(() => parseAnalyticsCsv(CSV.replace("0001,20", "0001,x"))).toThrow(/Unexpected value/);
    expect(() => parseAnalyticsCsv(CSV.replace("0001,20", "0000,20"))).toThrow(/twice/);
  });
  it("dry run saves nothing; import stores days and tables, re-import replaces, other sources are kept", async () => {
    const parsed = parseAnalyticsCsv(CSV);
    const dry = await importAnalytics(parsed, { newName: "x.test" }, true);
    expect(dry.written).toBe(false);
    expect(await prisma.channel.count()).toBe(0);

    const done = await importAnalytics(parsed, { newName: "x.test" }, false);
    expect(done.written).toBe(true);
    const id = done.channel.id!;
    expect(await prisma.websiteDailyMetric.count({ where: { propertyChannelId: id } })).toBe(4);

    await prisma.websiteDailyMetric.update({ where: { propertyChannelId_date: { propertyChannelId: id, date: new Date("2026-01-02T00:00:00Z") } }, data: { source: "manual", users: 999 } });
    const again = await importAnalytics(parsed, { channelId: id }, false);
    expect(again.keptDays).toBe(1);
    expect(again.replacesDays).toBe(3);
    const jan2 = await prisma.websiteDailyMetric.findFirst({ where: { propertyChannelId: id, date: new Date("2026-01-02T00:00:00Z") } });
    expect(jan2?.users).toBe(999);
    expect(await prisma.websitePeriodStat.count({ where: { kind: "VIEWS_BY_PAGE" } })).toBe(2);
    const stats = await getStats(id, "2026-01-01", "2026-01-04");
    expect(stats.SESSIONS_BY_CHANNEL?.[0]).toEqual({ key: "Direct", value: 60 });
  });
});

describe("Traffic acquisition report", () => {
  it("reads engaged sessions, key events and engagement time per channel", () => {
    const p = parseAnalyticsCsv("# Traffic acquisition: Session primary channel group (Default Channel Group)\n# Property: x.test\n# ----\n#\n# All Users\n" + P +
      "Session primary channel group (Default Channel Group),Sessions,Engaged sessions,Engagement rate,Average online session engagement,Online session events,Event count,Key events,Session key event rate,Total revenue\nDirect,100,40,0.4,22.5,4,300,12,0.1,0\n");
    expect(p.stats.SESSIONS_BY_CHANNEL).toEqual([{ key: "Direct", value: 100 }]);
    expect(p.stats.ENGAGED_SESSIONS_BY_CHANNEL).toEqual([{ key: "Direct", value: 40 }]);
    expect(p.stats.KEY_EVENTS_BY_CHANNEL).toEqual([{ key: "Direct", value: 12 }]);
    expect(p.stats.SESSION_ENGAGEMENT_SEC_BY_CHANNEL).toEqual([{ key: "Direct", value: 22.5 }]);
  });
});
