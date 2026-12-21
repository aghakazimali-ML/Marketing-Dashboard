import { beforeEach, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "@/lib/db";
import { parseCsv } from "@/lib/manual/csv";
import { convertUpload } from "@/lib/manual/convert";
import { runImport } from "@/lib/manual/import";
import { ManualError } from "@/lib/manual/service";

beforeEach(async () => {
  await prisma.channelDailyMetric.deleteMany();
  await prisma.channel.deleteMany();
});

async function xlsx(rows: (string | number | Date)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Data");
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function pdf(rows: string[][]) {
  const doc = new jsPDF();
  autoTable(doc, { head: [rows[0]], body: rows.slice(1) });
  return Buffer.from(doc.output("arraybuffer"));
}

const HEAD = ["platform", "channel", "date", "followers", "impressions"];

describe("upload conversion", () => {
  it("reads an Excel sheet, including real date cells, and imports it", async () => {
    const buf = await xlsx([HEAD, ["LINKEDIN", "Acme", new Date("2026-11-03T00:00:00Z"), 1500, 9000], ["LINKEDIN", "Acme", new Date("2026-11-04T00:00:00Z"), 1520, 9500]]);
    const out = await convertUpload(buf, "report.xlsx");
    expect(out.rows).toBe(2);
    expect(parseCsv(out.csv).rows[1]).toEqual(["LINKEDIN", "Acme", "2026-11-03", "1500", "9000"]);
    const res = await runImport("social", out.csv, { dryRun: false, createMissingChannels: true });
    expect(res.ok).toBe(true);
    const rows = await prisma.channelDailyMetric.findMany({ orderBy: { date: "asc" } });
    expect(rows.map((r) => [r.followers, r.source])).toEqual([[1500, "manual"], [1520, "manual"]]);
  });

  it("reads a table from a text-based PDF and imports it", async () => {
    const out = await convertUpload(pdf([HEAD, ["LINKEDIN", "Acme", "2026-11-05", "1600", "8000"], ["LINKEDIN", "Acme", "2026-11-06", "1650", "8200"]]), "report.pdf");
    const table = parseCsv(out.csv).rows;
    expect(table[0]).toEqual(HEAD);
    expect(table[1]).toEqual(["LINKEDIN", "Acme", "2026-11-05", "1600", "8000"]);
    const res = await runImport("social", out.csv, { dryRun: false, createMissingChannels: true });
    expect(res.ok).toBe(true);
    expect(await prisma.channelDailyMetric.count()).toBe(2);
  });

  it("refuses files that are not xlsx, csv-like or pdf, and old .xls", async () => {
    await expect(convertUpload(Buffer.from("hello"), "a.exe")).rejects.toBeInstanceOf(ManualError);
    await expect(convertUpload(Buffer.from("PK\u0003\u0004zzz"), "a.xls")).rejects.toThrow(/xlsx/);
  });

  it("refuses a PDF without a table and a corrupt xlsx", async () => {
    const doc = new jsPDF();
    doc.text("Just a sentence with no table", 10, 10);
    await expect(convertUpload(Buffer.from(doc.output("arraybuffer")), "x.pdf")).rejects.toThrow(/No table/);
    await expect(convertUpload(Buffer.from("PK\u0003\u0004not really"), "x.xlsx")).rejects.toThrow(/could not be read/);
  });

  it("rejects oversized uploads", async () => {
    await expect(convertUpload(Buffer.alloc(8_100_000), "big.xlsx")).rejects.toThrow(/too large/);
  });
});
