import { beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "@e965/xlsx";
import { zipSync } from "fflate";
import { prisma } from "@/lib/db";
import { LinkedInError, parseLinkedInZip } from "@/lib/linkedin/parse";
import { importLinkedIn } from "@/lib/linkedin/store";

const NOTE = ["Aggregated engagement metrics…"];
const MH = ["Date", "Impressions (organic)", "Impressions (sponsored)", "Impressions (total)", "Unique impressions (organic)", "Clicks (organic)", "Clicks (sponsored)", "Clicks (total)", "Reactions (organic)", "Reactions (sponsored)", "Reactions (total)", "Comments (organic)", "Comments (sponsored)", "Comments (total)", "Reposts (organic)", "Reposts (sponsored)", "Reposts (total)"];
const PH = ["Post title", "Post link", "Post type", "Campaign name", "Posted by", "Created date", "Campaign start date", "Campaign end date", "Audience", "Impressions", "Views", "Offsite Views", "Clicks", "Click through rate (CTR)", "Likes", "Comments", "Reposts", "Follows", "Engagement rate", "Content Type"];
const link = (n: number) => `https://www.linkedin.com/feed/update/urn:li:activity:75000000000000000${n}`;
const post = (t: string, n: number, type: string, imp: number) => [t, link(n), type, "", "A", "12/02/2026", "", "", "All followers", imp, "", "", 5, 0.05, 2, 1, 0, "", 0.08, ""];

function book(sheets: Record<string, unknown[][]>) {
  const wb = XLSX.utils.book_new();
  for (const [n, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "biff8" }));
}
const content = (extra: unknown[][] = []) =>
  book({
    Metrics: [NOTE, MH, ["12/01/2026", 10, 5, 15, 8, 2, 1, 3, 1, 0, 1, 0, 0, 0, 0, 0, 0], ["12/02/2026", 20, 0, 20, 9, 1, 0, 1, 2, 0, 2, -1, 0, -1, 0, 0, 0], ...extra],
    "All posts": [["Engagement metrics for individual posts."], PH, post("Boosted post\nmore", 1, "Organic", 100), post("Boosted post\nmore", 1, "Sponsored", 900), post("Boosted post\nmore", 1, "Total", 1000), post("Plain", 2, "Organic", 50)],
  });
const followers = book({
  "New followers": [["Date", "Sponsored followers", "Organic followers", "Auto-invited followers", "Total followers"], ["12/01/2026", 0, 4, 0, 4], ["12/02/2026", 1, 2, 0, 3]],
  Location: [["Location", "Total followers"], ["Lahore, Pakistan", 100], ["Dubai", 50]],
  Seniority: [["Seniority", "Total followers"], ["Entry", 70]],
});
const zip = (files: Record<string, Uint8Array>) => zipSync(files);
const OK = { "Gulf/x_content_1.xls": content(), "Gulf/x_followers_1.xls": followers };

beforeEach(async () => {
  await prisma.channelAudience.deleteMany();
  await prisma.post.deleteMany();
  await prisma.channelDailyMetric.deleteMany();
  await prisma.channel.deleteMany();
});

describe("LinkedIn exports", () => {
  it("reads daily metrics, whole posts and the follower breakdown", () => {
    const p = parseLinkedInZip(zip(OK));
    const r = p.regions[0];
    expect(r.region).toBe("Gulf");
    expect(r.days).toHaveLength(2);
    expect(r.days[0]).toMatchObject({ impressions: 15, clicks: 3, likes: 1, newFollowers: 4, engagement: 4 });
    expect(r.days[1].comments).toBe(0); // -1 correction read as 0
    expect(r.adjustedCells).toBe(1);
    expect(r.posts).toHaveLength(2);
    expect(r.posts.find((x) => x.title === "Boosted post")).toMatchObject({ impressions: 1000, sponsored: true });
    expect(r.audience.LOCATION).toHaveLength(2);
  });
  it("refuses bad input", () => {
    expect(() => parseLinkedInZip(new Uint8Array([1, 2, 3]))).toThrow(LinkedInError);
    expect(() => parseLinkedInZip(zip({ "a/readme.txt": new Uint8Array([1]) }))).toThrow(/No LinkedIn exports/);
    expect(() => parseLinkedInZip(zip({ "Gulf/x_followers_1.xls": followers }))).toThrow(/content/);
    expect(() => parseLinkedInZip(zip({ "Gulf/x_content_1.xls": new Uint8Array([9, 9, 9, 9]) }))).toThrow(LinkedInError);
  });
  it("dry run saves nothing; import stores a page per region; re-import is safe; manual days are kept", async () => {
    const parsed = parseLinkedInZip(zip(OK));
    const dry = await importLinkedIn(parsed, {}, true);
    expect(dry.written).toBe(false);
    expect(dry.regions[0].channelName).toBe("NETS International Gulf");
    expect(await prisma.channel.count()).toBe(0);

    await importLinkedIn(parsed, { Gulf: "Gulf page" }, false);
    const ch = await prisma.channel.findFirstOrThrow({ where: { name: "Gulf page" } });
    expect(ch.platform).toBe("LINKEDIN");
    expect(await prisma.channelDailyMetric.count({ where: { channelId: ch.id } })).toBe(2);
    expect(await prisma.post.count({ where: { channelId: ch.id } })).toBe(2);

    await prisma.channelDailyMetric.updateMany({ where: { channelId: ch.id, date: new Date("2026-12-01T00:00:00Z") }, data: { source: "manual", impressions: 999 } });
    const again = await importLinkedIn(parsed, { Gulf: "Gulf page" }, false);
    expect(again.regions[0].keptDays).toBe(1);
    expect((await prisma.channelDailyMetric.findFirstOrThrow({ where: { channelId: ch.id, date: new Date("2026-12-01T00:00:00Z") } })).impressions).toBe(999);
    expect(await prisma.postMetrics.count()).toBe(2);
    expect(await prisma.channelAudience.count({ where: { channelId: ch.id } })).toBe(3);
  });
  it("rejects two regions with the same page name", async () => {
    const parsed = parseLinkedInZip(zip({ ...OK, "Apac/y_content_1.xls": content(), "Apac/y_followers_1.xls": followers }));
    await expect(importLinkedIn(parsed, { Gulf: "Same", Apac: "same" }, true)).rejects.toThrow(/same page name/);
  });
});

describe("one page on its own", () => {
  it("returns that page's numbers, trend and posts only", async () => {
    const { GET } = await import("@/app/api/channel-detail/[id]/route");
    const { NextRequest } = await import("next/server");
    const { createSessionToken, hashPassword, SESSION_COOKIE } = await import("@/lib/auth/session");
    await prisma.auditLog.deleteMany();
    await prisma.teamMember.deleteMany();
    await prisma.dashboardOwner.deleteMany();
    await prisma.dashboardOwner.create({ data: { id: 1, name: "O", email: "own@x.com", passwordHash: await hashPassword("correct-horse-battery") } });
    const parsed = parseLinkedInZip(zip({ ...OK, "Apac/y_content_1.xls": content(), "Apac/y_followers_1.xls": followers }));
    await importLinkedIn(parsed, { Gulf: "Gulf page", Apac: "Apac page" }, false);
    const gulf = await prisma.channel.findFirstOrThrow({ where: { name: "Gulf page" } });
    const token = await createSessionToken("own@x.com", "ADMIN", undefined, { sessionVersion: 0 });
    const call = (id: string) => GET(new NextRequest(`http://localhost/api/channel-detail/${id}?from=2026-12-01&to=2026-12-02`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } }), { params: Promise.resolve({ id }) });
    const res = await call(gulf.id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.channel.name).toBe("Gulf page");
    expect(body.current.impressions).toBe(35);
    expect(body.series).toHaveLength(2);
    expect(body.posts.map((p: { title: string }) => p.title).sort()).toEqual(["Boosted post", "Plain"]);
    expect((await call("nopenopenope1")).status).toBe(404);
    expect((await call("bad-id")).status).toBe(400);
  });
});
