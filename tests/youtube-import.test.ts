import { beforeEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { prisma } from "@/lib/db";
import { YoutubeError, parseYoutubeZips } from "@/lib/youtube/parse";
import { importYoutube } from "@/lib/youtube/store";

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const SRC = zip({
  "Table data.csv": "Traffic source,Views,Watch time (hours),Average view duration,Thumbnail impressions,Thumbnail click-through rate (%)\nTotal,30,5.5,0:00:20,1000,2.5\nYouTube search,20,4,0:01:00,800,3\nShorts feed,10,1.5,0:00:10,,\n",
  "Totals.csv": "Date,Views\n2026-01-01,10\n2026-01-02,20\n",
  "Chart data.csv": "Date,Traffic source,Views\n2026-01-01,YouTube search,7\n2026-01-01,Shorts feed,3\n2026-01-02,YouTube search,20\n",
});
const VID = zip({
  "Table data.csv": 'Content,Video title,Video publish time,Duration,New viewers,Stayed to watch (%),Subscribers gained,Subscribers lost,Likes,Shares,Views,Watch time (hours),Subscribers,Average view duration,Thumbnail impressions,Thumbnail click-through rate (%)\nTotal,,,,0,34.1,9,2,12,3,30,5.5,7,0:00:20,1000,2.5\nabc_123,"A, B",\"Jan 05, 2026\",120,,,9,2,12,3,30,5.5,7,0:00:20,1000,2.5\n'.replace('"Jan 05, 2026"', '"Jan 5, 2026"'),
  "Totals.csv": "Date,New viewers\n2026-01-01,5\n",
});
const GEO = zip({ "Table data.csv": "Geography,Views,Watch time (hours),Average view duration\nTotal,30,5.5,0:00:20\nPK,25,5,0:00:20\nGB,5,0.5,0:00:20\n", "Totals.csv": "Date,Views\n2026-01-01,10\n2026-01-02,20\n" });

beforeEach(async () => {
  await prisma.channelDailyMetric.deleteMany();
  await prisma.websitePeriodStat.deleteMany();
  await prisma.channelDailyBreakdown.deleteMany();
  await prisma.channel.deleteMany();
});

describe("YouTube Studio exports", () => {
  it("parses source, video and country reports and daily views", () => {
    const p = parseYoutubeZips([{ name: "s.zip", bytes: SRC }, { name: "v.zip", bytes: VID }, { name: "g.zip", bytes: GEO }]);
    expect(p.days.map((d) => d.videoViews)).toEqual([10, 20]);
    expect(p.videos[0]).toMatchObject({ externalId: "abc_123", title: "A, B", views: 30, likes: 12, ctr: 2.5 });
    expect(p.stats.YT_AVG_SEC_BY_SOURCE?.find((r) => r.key === "YouTube search")?.value).toBe(60);
    expect(p.stats.YT_VIEWS_BY_COUNTRY).toHaveLength(2);
    expect(p.stats.YT_TOTALS?.find((r) => r.key === "Subscribers gained")?.value).toBe(9);
  });
  it("refuses unknown or duplicate reports", () => {
    expect(() => parseYoutubeZips([{ name: "x.zip", bytes: new Uint8Array([1, 2, 3]) }])).toThrow(YoutubeError);
    expect(() => parseYoutubeZips([{ name: "a.zip", bytes: GEO }, { name: "b.zip", bytes: GEO }])).toThrow(/two of the files/);
    expect(() => parseYoutubeZips([{ name: "a.zip", bytes: zip({ "Table data.csv": "Device,Views\nTotal,1\n" }) }])).toThrow(/not a report/);
  });
  it("imports, replaces on re-import and keeps hand-entered days", async () => {
    const p = parseYoutubeZips([{ name: "s.zip", bytes: SRC }, { name: "v.zip", bytes: VID }]);
    const done = await importYoutube(p, { newName: "NETS" }, false);
    const id = done.channel.id!;
    expect(await prisma.post.count({ where: { channelId: id, platform: "YOUTUBE" } })).toBe(1);
    await prisma.channelDailyMetric.update({ where: { channelId_date: { channelId: id, date: new Date("2026-01-02T00:00:00Z") } }, data: { source: "manual", videoViews: 99 } });
    const again = await importYoutube(p, { channelId: id }, false);
    expect(again.keptDays).toBe(1);
    const rows = await prisma.channelDailyMetric.findMany({ where: { channelId: id }, orderBy: { date: "asc" } });
    expect(rows.map((r) => r.videoViews)).toEqual([10, 99]);
    expect(await prisma.websitePeriodStat.count({ where: { channelId: id, kind: "YT_VIEWS_BY_SOURCE" } })).toBe(2);
    expect(await prisma.postMetrics.count()).toBe(1);
  });

  it("daily metrics from any Totals header, breakdown rows, date-filtered sums", async () => {
    const watch = zip({ "Table data.csv": "Geography,Views,Watch time (hours),Average view duration\nTotal,30,5.5,0:00:20\nPK,30,5.5,0:00:20\n", "Totals.csv": "Date,Watch time (hours)\n2026-01-01,1.5\n2026-01-02,2\n",
      "Chart data.csv": "Date,Geography,Views\n2026-01-01,PK,10\n2026-01-02,PK,20\n" });
    const subs = zip({ "Table data.csv": "Traffic source,Views\nTotal,1\nDirect,1\n", "Totals.csv": "Date,Subscribers\n2026-01-01,4\n2026-01-02,-1\n" });
    const p = parseYoutubeZips([{ name: "w.zip", bytes: watch }, { name: "s.zip", bytes: subs }]);
    expect(p.dailyMetrics.sort()).toEqual(["Subscribers", "Watch time"]);
    expect(p.days.map((d) => [d.watchTimeMin, d.newFollowers])).toEqual([[90, 4], [120, -1]]);
    expect(p.breakdown).toHaveLength(2);
    const done = await importYoutube(parseYoutubeZips([{ name: "a.zip", bytes: SRC }, { name: "w.zip", bytes: watch }]), { newName: "NETS" }, false);
    await importYoutube(parseYoutubeZips([{ name: "s.zip", bytes: subs }]), { channelId: done.channel.id! }, false);
    const rows = await prisma.channelDailyMetric.findMany({ where: { channelId: done.channel.id! }, orderBy: { date: "asc" } });
    expect(rows.map((r) => [r.videoViews, r.watchTimeMin, r.newFollowers])).toEqual([[10, 90, 4], [20, 120, -1]]);
    const b = await prisma.channelDailyBreakdown.groupBy({ by: ["dimension"], where: { channelId: done.channel.id! }, _count: true });
    expect(b.map((x) => [x.dimension, x._count]).sort()).toEqual([["COUNTRY", 2], ["SOURCE", 3]]);
  });
});
