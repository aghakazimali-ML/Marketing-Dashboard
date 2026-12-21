import ExcelJS from "exceljs";
import { MAX_CSV_ROWS, toCsv } from "@/lib/manual/csv";
import { ManualError } from "@/lib/manual/service";

export const MAX_UPLOAD_BYTES = 8_000_000;

export type Converted = { csv: string; rows: number; note: string };

const isPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";
const isZip = (b: Buffer) => b[0] === 0x50 && b[1] === 0x4b; // "PK": .xlsx files are zip archives

/** Turn an uploaded Excel or PDF file into CSV text, which then goes through the same check-and-import as pasted CSV. */
export async function convertUpload(buf: Buffer, filename: string): Promise<Converted> {
  if (buf.length > MAX_UPLOAD_BYTES) throw new ManualError("That file is too large (8 MB maximum).");
  if (isPdf(buf)) return pdfToCsv(buf);
  if (isZip(buf) && /\.xlsx$/i.test(filename)) return xlsxToCsv(buf);
  if (/\.xls$/i.test(filename)) throw new ManualError("Old .xls files are not supported. Save it as .xlsx or .csv and try again.");
  throw new ManualError("Upload a .csv, .xlsx or text-based .pdf file.");
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return "";
  }
  return String(v);
}

export async function xlsxToCsv(buf: Buffer): Promise<Converted> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  } catch {
    throw new ManualError("That Excel file could not be read. Is it a valid .xlsx file?");
  }
  const sheet = wb.worksheets.find((s) => s.actualRowCount > 0);
  if (!sheet) throw new ManualError("The Excel file has no data.");
  if (sheet.actualRowCount > MAX_CSV_ROWS + 1) throw new ManualError(`The sheet has more than ${MAX_CSV_ROWS} rows. Split it into smaller files.`);
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) cells.push(cellText(row.getCell(c).value).trim());
    if (cells.some(Boolean)) rows.push(cells);
  });
  const more = wb.worksheets.filter((s) => s.actualRowCount > 0).length > 1;
  return { csv: toCsv(rows), rows: Math.max(0, rows.length - 1), note: `Read sheet “${sheet.name}”${more ? " (only the first sheet with data is used)" : ""}.` };
}

type Item = { str: string; x: number; y: number; w: number };

/** Group the text of a text-based PDF into table rows (by vertical position) and cells (by horizontal gaps). */
export async function pdfToCsv(buf: Buffer): Promise<Converted> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf));
  } catch {
    throw new ManualError("That PDF could not be read.");
  }
  if (pdf.numPages > 40) throw new ManualError("That PDF has more than 40 pages. Split it into smaller files.");
  const lines: string[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width });
    }
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let rowItems: Item[] = [];
    const flush = () => {
      if (!rowItems.length) return;
      rowItems.sort((a, b) => a.x - b.x);
      const cells: string[] = [];
      let prevEnd = -Infinity;
      for (const it of rowItems) {
        if (cells.length && it.x - prevEnd < 4) cells[cells.length - 1] += it.str;
        else cells.push(it.str);
        prevEnd = it.x + it.w;
      }
      lines.push(cells.map((c) => c.trim()));
      rowItems = [];
    };
    let lastY = Infinity;
    for (const it of items) {
      if (Math.abs(it.y - lastY) > 3) flush();
      lastY = it.y;
      rowItems.push(it);
    }
    flush();
  }
  // Keep only table-like lines: at least two cells.
  const table = lines.filter((l) => l.length >= 2);
  if (table.length < 2) throw new ManualError("No table was found in that PDF. Scanned or image-only PDFs can’t be read; export the data as .xlsx or .csv instead.");
  if (table.length > MAX_CSV_ROWS + 1) throw new ManualError(`The PDF has more than ${MAX_CSV_ROWS} rows. Split it into smaller files.`);
  return { csv: toCsv(table), rows: table.length - 1, note: "Read the table from the PDF. Check the columns below before importing." };
}
