import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/db";
import { createSessionToken, hashPassword, SESSION_COOKIE } from "@/lib/auth/session";
import { ExportError, parseExportZip } from "@/lib/searchconsole/parse";
import { importSearchConsole } from "@/lib/searchconsole/store";
import { getReport, getSearchDays, summarize } from "@/lib/searchconsole/queries";
import { POST as upload } from "@/app/api/manual/search-console/route";
import { GET as getSummary } from "@/app/api/search-console/route";
import { GET as getReports } from "@/app/api/search-console/reports/route";

const CHART = "Date,Clicks,Impressions,CTR,Position\n2026-01-01,10,100,10%,5\n2026-01-02,20,300,6.67%,7\n2026-01-03,0,100,0%,9\n";
const QUERIES = 'Top queries,Clicks,Impressions,CTR,Position\nnets,25,300,8.33%,6\n"a, b",5,200,2.5%,8\n';
const PAGES = "Top pages,Clicks,Impressions,CTR,Position\nhttps://x.test/,30,500,6%,6\n";
const FILTERS = 'Filter,Value\nSearch type,Web (text-based)\nDate,"Jan 1, 2026-Jan 3, 2026"\n';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const OK = { "Chart.csv": CHART, "Queries.csv": QUERIES, "Pages.csv": PAGES, "Filters.csv": FILTERS };

beforeEach(async () => {
  await prisma.searchConsoleRow.deleteMany();
  await prisma.searchConsoleDaily.deleteMany();
  await prisma.channel.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.teamMember.deleteMany();
  await prisma.dashboardOwner.deleteMany();
});

describe("parsing", () => {
  it("reads daily totals, reports and the period", () => {
    const p = parseExportZip(zip(OK), new Date("2026-02-01"));
    expect(p.days).toHaveLength(3);
    expect(p.periodStart.toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(p.periodEnd.toISOString().slice(0, 10)).toBe("2026-01-03");
    expect(p.reports.QUERY?.map((r) => r.key)).toEqual(["nets", "a, b"]);
    expect(p.warnings.some((w) => /countries/i.test(w))).toBe(true);
  });
  it("refuses filtered exports, other search types, bad zips and bad values", () => {
    const now = new Date("2026-02-01");
    expect(() => parseExportZip(zip({ ...OK, "Filters.csv": "Filter,Value\nQuery,contains: nets\n" }), now)).toThrow(/filtered by Query/);
    expect(() => parseExportZip(zip({ ...OK, "Filters.csv": "Filter,Value\nSearch type,Image\n" }), now)).toThrow(/Image/);
    expect(() => parseExportZip(strToU8("not a zip"), now)).toThrow(ExportError);
    expect(() => parseExportZip(zip({ "Queries.csv": QUERIES }), now)).toThrow(/Chart\.csv/);
    expect(() => parseExportZip(zip({ "Chart.csv": CHART.replace("10,100", "-1,100") }), now)).toThrow(/line 2/);
    expect(() => parseExportZip(zip({ "Chart.csv": CHART.replace("2026-01-02", "2026-01-01") }), now)).toThrow(/more than once/);
    expect(() => parseExportZip(zip({ "Chart.csv": CHART.replace("2026-01-03", "2099-01-03") }), now)).toThrow(/future/);
    expect(() => parseExportZip(zip({ "Chart.csv": "Date,Clicks\n2026-01-01,1\n" }), now)).toThrow(/columns/);
  });
});

describe("import and queries", () => {
  it("stores days and reports, previews with dryRun, and a re-import replaces the same period", async () => {
    const parsed = parseExportZip(zip(OK), new Date("2026-02-01"));
    const preview = await importSearchConsole(parsed, { newName: "Site" }, true);
    expect(preview.written).toBe(false);
    expect(await prisma.searchConsoleDaily.count()).toBe(0);
    expect(await prisma.channel.count()).toBe(0);

    const first = await importSearchConsole(parsed, { newName: "Site" }, false);
    expect(first.written).toBe(true);
    expect(first.channel.created).toBe(true);
    expect(await prisma.searchConsoleDaily.count()).toBe(3);
    expect(await prisma.searchConsoleRow.count()).toBe(3);

    const again = await importSearchConsole(parsed, { channelId: first.channel.id! }, false);
    expect(again.replacesDays).toBe(3);
    expect(await prisma.searchConsoleDaily.count()).toBe(3);
    expect(await prisma.searchConsoleRow.count()).toBe(3);
    expect(await prisma.channel.count()).toBe(1);
  });

  it("filters by date range, aggregates with impression-weighted position, and compares periods", async () => {
    const parsed = parseExportZip(zip(OK), new Date("2026-02-01"));
    const { channel } = await importSearchConsole(parsed, { newName: "Site" }, false);
    const days = await getSearchDays(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-02T00:00:00Z"), channel.id!);
    expect(days.map((d) => d.date)).toEqual(["2026-01-01", "2026-01-02"]);
    const t = summarize(days);
    expect(t).toMatchObject({ clicks: 30, impressions: 400 });
    expect(t.ctr).toBe(7.5);
    expect(t.position).toBe(6.5); // (5*100 + 7*300) / 400

    // A second, shorter export for another period is kept next to the first, so the two can be compared.
    const march = parseExportZip(zip({ "Chart.csv": "Date,Clicks,Impressions,CTR,Position\n2026-03-01,5,50,10%,4\n", "Queries.csv": 'Top queries,Clicks,Impressions,CTR,Position\nnets,10,40,25%,3\n' }), new Date("2026-04-01"));
    await importSearchConsole(march, { channelId: channel.id! }, false);
    const r = await getReport("QUERY", "2026-03-01_2026-03-01", "2026-01-01_2026-01-03", channel.id!);
    expect(r.periods.map((p) => p.start)).toEqual(["2026-03-01", "2026-01-01"]);
    const nets = r.rows.find((x) => x.key === "nets")!;
    expect(nets.compare?.clicks).toBe(25);
    expect(nets.clicksChangePct).toBe(Math.round(((10 / 1 - 25 / 3) / (25 / 3)) * 10000) / 100); // per-day, periods differ in length
    expect(r.compare?.days).toBe(3);
  });
});

describe("API", () => {
  async function cookies() {
    await prisma.dashboardOwner.create({ data: { id: 1, name: "O", email: "own@x.com", passwordHash: await hashPassword("correct-horse-battery") } });
    const admin = `${SESSION_COOKIE}=${await createSessionToken("own@x.com", "ADMIN", undefined, { sessionVersion: 0 })}`;
    const m = await prisma.teamMember.create({ data: { name: "A", email: "an@x.com", role: "ANALYST", passwordHash: await hashPassword("correct-horse-battery"), isActive: true } });
    const analyst = `${SESSION_COOKIE}=${await createSessionToken("an@x.com", "ANALYST", m.id, { sessionVersion: m.sessionVersion })}`;
    return { admin, analyst };
  }
  const form = (file: Uint8Array, extra: Record<string, string>) => {
    const f = new FormData();
    f.append("file", new File([file as BlobPart], "export.zip", { type: "application/zip" }));
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  };
  const post = (c: string | null, body: FormData) => upload(new NextRequest("http://localhost/api/manual/search-console", { method: "POST", body, headers: c ? { cookie: c } : {} }));

  it("needs an admin to upload, reports problems as 400, and lets analysts read", async () => {
    const { admin, analyst } = await cookies();
    expect((await post(null, form(zip(OK), { newName: "S" }))).status).toBe(401);
    expect((await post(admin, form(strToU8("nope"), { newName: "S" }))).status).toBe(400);

    const dry = await (await post(admin, form(zip(OK), { newName: "Site", dryRun: "true" }))).json();
    expect(dry.written).toBe(false);
    expect(await prisma.searchConsoleDaily.count()).toBe(0);
    const res = await post(admin, form(zip(OK), { newName: "Site", dryRun: "false" }));
    expect(res.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "data.imported" } })).toBe(1);

    expect((await post(analyst, form(zip(OK), { newName: "S", dryRun: "false" }))).status).toBe(403);
    const read = await getSummary(new NextRequest("http://localhost/api/search-console?preset=custom&from=2026-01-01&to=2026-01-03", { headers: { cookie: analyst } }));
    const body = await read.json();
    expect(body.totals).toMatchObject({ clicks: 30, impressions: 500 });
    expect(body.coverage).toMatchObject({ first: "2026-01-01", last: "2026-01-03", days: 3 });
    // A range that starts before and ends after the stored days is trimmed to them: no "stored for 3 of 400 days" warning.
    const wide = await (await getSummary(new NextRequest("http://localhost/api/search-console?preset=custom&from=2025-07-01&to=2026-12-22", { headers: { cookie: analyst } }))).json();
    expect(wide).toMatchObject({ haveDays: 3, needDays: 3, range: { from: "2026-01-01", to: "2026-01-03" } });

    const rep = await (await getReports(new NextRequest("http://localhost/api/search-console/reports?dimension=PAGE", { headers: { cookie: admin } }))).json();
    expect(rep.rows[0].key).toBe("https://x.test/");
    expect((await getReports(new NextRequest("http://localhost/api/search-console/reports?dimension=BOGUS", { headers: { cookie: admin } }))).status).toBe(400);
  });
});

describe("monthly Chart.csv", () => {
  it("shares each month's totals evenly over its days and keeps the sums exact", () => {
    const chart = "Date Range,Clicks,Impressions,CTR,Position\n2026-01-01 - 2026-01-31,2207,50692,4.35%,13.2\n2026-02-01 - 2026-02-28,2038,49986,4.08%,11.5\n";
    const p = parseExportZip(zip({ ...OK, "Chart.csv": chart }));
    expect(p.days).toHaveLength(59);
    expect(p.days.slice(0, 31).reduce((s, d) => s + d.clicks, 0)).toBe(2207);
    expect(p.days.slice(0, 31).reduce((s, d) => s + d.impressions, 0)).toBe(50692);
    expect(p.days[31].position).toBe(11.5);
    expect(p.warnings.join(" ")).toMatch(/grouped by month/);
  });
});
