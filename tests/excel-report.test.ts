import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildReportWorkbook } from "@/lib/reports/excel";

describe("Excel report", () => {
  it("builds a valid .xlsx with the expected sheets, empty cells for missing metrics and neutralised formulas", async () => {
    const buf = await buildReportWorkbook({
      kpi: { Followers: 1200, Impressions: null },
      allPagesComparison: [{ platform: "LINKEDIN", name: "=HYPERLINK(\"http://x\")", followers: 10, newFollowers: 1, impressions: null, engagement: 2, engagementRate: 0.5, clicks: 3, growthPct: 1.2 }],
      topPosts: [],
      website: { trafficSources: [{ source: "Direct", users: 5, sessions: 9 }] },
      executiveSummary: "ok",
    });
    const bytes = Buffer.from(buf as ArrayBuffer);
    expect(bytes.subarray(0, 2).toString()).toBe("PK"); // xlsx is a zip archive

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["KPI", "All Pages", "Top Posts", "Traffic Sources", "Summary"]);
    expect(wb.getWorksheet("KPI")?.getCell("B3").value).toBeNull(); // null metric stays empty, never 0
    expect(String(wb.getWorksheet("All Pages")?.getCell("B2").value)).not.toMatch(/^=/); // formula neutralised
  });
});
