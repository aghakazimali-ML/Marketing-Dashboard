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
