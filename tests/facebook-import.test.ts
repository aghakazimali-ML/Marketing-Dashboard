import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { FacebookError, decodeText, parseFacebookCsvs } from "@/lib/facebook/parse";
import { importFacebook } from "@/lib/facebook/store";

const f = (title: string, rows: string) => `sep=,\n"${title}"\n"Date","Primary"\n${rows.split(";").map((r) => { const [d, v] = r.split(" "); return `"${d}T00:00:00","${v}"`; }).join("\n")}\n\n`;
const FILES = [
  { name: "Views.csv", text: f("Views", "2026-01-01 100;2026-01-02 200;2026-01-03 300") },
  { name: "Follows.csv", text: f("Facebook follows", "2026-01-01 1;2026-01-02 2;2026-01-03 3") },
  { name: "Interactions.csv", text: f("Content interactions", "2026-01-02 9;2026-01-03 8") },
];

beforeEach(async () => {
  await prisma.channelDailyMetric.deleteMany();
  await prisma.channel.deleteMany();
});

describe("Facebook daily exports", () => {
  it("merges one-metric files by day", () => {
    const p = parseFacebookCsvs(FILES);
    expect(p.days).toHaveLength(3);
    expect(p.days[0]).toMatchObject({ impressions: 100, newFollowers: 1, engagement: null });
    expect(p.days[2]).toMatchObject({ impressions: 300, engagement: 8 });
    expect(p.files.map((x) => x.label)).toEqual(["Views", "New follows", "Content interactions"]);
    expect(p.files[0].total).toBe(600);
  });
  it("reads the UTF-16 files Meta produces", () => {
    const le = new Uint8Array([0xff, 0xfe, ...Buffer.from(FILES[0].text, "utf16le")]);
    const be = Buffer.from(FILES[0].text, "utf16le").swap16();
    expect(decodeText(le)).toBe(FILES[0].text);
    expect(decodeText(new Uint8Array([0xfe, 0xff, ...be]))).toBe(FILES[0].text);
    expect(parseFacebookCsvs([{ name: "v.csv", text: decodeText(le) }]).days).toHaveLength(3);
  });
  it("refuses unknown metrics, repeats, bad rows", () => {
    expect(() => parseFacebookCsvs([{ name: "a.csv", text: f("Something", "2026-01-01 1") }])).toThrow(FacebookError);
    expect(() => parseFacebookCsvs([FILES[0], FILES[0]])).toThrow(/two of the files/);
    expect(() => parseFacebookCsvs([{ name: "a.csv", text: f("Views", "2026-01-01 x") }])).toThrow(/unexpected row/);
    expect(() => parseFacebookCsvs([{ name: "a.csv", text: f("Views", "2026-01-01 1;2026-01-01 2") }])).toThrow(/twice/);
  });
  it("dry run saves nothing; import stores, re-import replaces, manual rows stay", async () => {
    const parsed = parseFacebookCsvs(FILES);
    expect((await importFacebook(parsed, { newName: "NETS" }, true)).written).toBe(false);
    expect(await prisma.channel.count()).toBe(0);
    const done = await importFacebook(parsed, { newName: "NETS" }, false);
    const id = done.channel.id!;
    expect(await prisma.channelDailyMetric.count({ where: { channelId: id } })).toBe(3);
    await prisma.channelDailyMetric.update({ where: { channelId_date: { channelId: id, date: new Date("2026-01-02T00:00:00Z") } }, data: { source: "manual", impressions: 7 } });
    const again = await importFacebook(parsed, { channelId: id }, false);
    expect(again.keptDays).toBe(1);
    const rows = await prisma.channelDailyMetric.findMany({ where: { channelId: id }, orderBy: { date: "asc" } });
    expect(rows.map((r) => r.impressions)).toEqual([100, 7, 300]);
    expect(rows[0]).toMatchObject({ newFollowers: 1, engagement: null, source: "import" });
  });

  it("Instagram: own titles, sparse follows count as 0, negatives clamp to 0, stored under an Instagram account", async () => {
    const parsed = parseFacebookCsvs([
      { name: "Visits.csv", text: f("Instagram profile visits", "2026-01-01 4;2026-01-02 5;2026-01-03 6") },
      { name: "Follows.csv", text: f("Instagram follows", "2026-01-02 2") },
      { name: "Interactions.csv", text: f("Content interactions", "2026-01-01 3;2026-01-02 -1;2026-01-03 0") },
      { name: "Reach.csv", text: f("Reach", "2026-01-01 50;2026-01-02 60;2026-01-03 70") },
    ]);
    expect(parsed.days.map((d) => d.newFollowers)).toEqual([null, 2, 0]);
    expect(parsed.days.map((d) => d.engagement)).toEqual([3, 0, 0]);
    expect(parsed.warnings.join(" ")).toMatch(/negative/);
    const done = await importFacebook(parsed, { newName: "NETS Instagram" }, false, "INSTAGRAM");
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: done.channel.id! } })).platform).toBe("INSTAGRAM");
    await expect(importFacebook(parsed, { channelId: done.channel.id! }, true, "FACEBOOK")).rejects.toThrow(/Facebook page/);
  });

  it("Content export: posts with lifetime metrics, alone or with daily files", async () => {
    const text = `\uFEFFPost ID,Title,Description,Publish time,Permalink,Post type,Views,Viewers,"Reactions, comments and shares",Reactions,Comments,Shares,Total clicks\n` +
      `111,Hello,"Hello\nworld",12/11/2026 04:30,https://www.facebook.com/reel/1/,Videos,200,100,10,8,1,1,20\n222,,Hiring now,01/05/2026 09:00,,Photos,50,40,0,0,0,0,\n`;
    const parsed = parseFacebookCsvs([{ name: "Jan-01-2026_Dec-21-2026_1_facebook.csv", text }, FILES[0]]);
    expect(parsed.posts).toHaveLength(2);
    expect(parsed.posts[1]).toMatchObject({ externalId: "111", postType: "reel", title: "Hello", engagementRate: 5, ctr: 10 });
    expect(parsed.asOf.toISOString().slice(0, 10)).toBe("2026-12-21");
    const done = await importFacebook(parsed, { newName: "NETS Posts" }, false);
    expect(await prisma.post.count({ where: { channelId: done.channel.id! } })).toBe(2);
    await importFacebook(parsed, { channelId: done.channel.id! }, false);
    expect(await prisma.postMetrics.count()).toBe(2);
    const only = parseFacebookCsvs([{ name: "p.csv", text }]);
    expect(only.days).toHaveLength(0);
    expect((await importFacebook(only, { channelId: done.channel.id! }, true)).posts).toBe(2);
  });

  it("Instagram content export: IG types, saves, other accounts left out", () => {
    const text = `Post ID,Account username,Description,Publish time,Permalink,Post type,Views,Reach,Likes,Shares,Comments,Saves\n1,nets,Hi,01/02/2026 10:00,https://www.instagram.com/reel/a/,IG reel,100,50,4,1,0,5\n2,nets,Yo,01/03/2026 10:00,,IG carousel,10,5,0,0,0,0\n3,other,Nope,01/04/2026 10:00,,IG image,10,5,0,0,0,0\n`;
    const p = parseFacebookCsvs([{ name: "Jan-01-2026_Dec-21-2026_1_ins.csv", text }]);
    expect(p.posts.map((x) => [x.externalId, x.postType])).toEqual([["1", "reel"], ["2", "carousel"]]);
    expect(p.posts[0]).toMatchObject({ saves: 5, likes: 4, engagementRate: 10 });
    expect(p.warnings.join(" ")).toMatch(/other accounts \(other\)/);
  });
  it("works out a running follower total backwards from today's total", async () => {
    const parsed = parseFacebookCsvs(FILES);
    const out = await importFacebook(parsed, { newName: "NETS International" }, false, "FACEBOOK", 1000);
    const rows = await prisma.channelDailyMetric.findMany({ where: { channelId: out.channel.id! }, orderBy: { date: "asc" }, select: { followers: true } });
    expect(rows.map((r) => r.followers)).toEqual([995, 997, 1000]);
    expect(out.warnings.join(" ")).toMatch(/worked out backwards/);
  });
});
