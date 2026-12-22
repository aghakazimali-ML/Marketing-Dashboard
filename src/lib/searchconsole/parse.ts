import { unzipSync } from "fflate";
import { parseCsv } from "@/lib/manual/csv";

/** Search Console exports a zip of CSV files (Chart, Queries, Pages, Countries, Devices, Search appearance, Filters). */
import { DIMENSIONS, DIMENSION_LABEL, type Dimension } from "@/lib/searchconsole/dimensions";
export { DIMENSIONS, DIMENSION_LABEL };
export type { Dimension };

const FILES: { name: string; dimension: Dimension }[] = [
  { name: "queries.csv", dimension: "QUERY" },
  { name: "pages.csv", dimension: "PAGE" },
  { name: "countries.csv", dimension: "COUNTRY" },
  { name: "devices.csv", dimension: "DEVICE" },
  { name: "search appearance.csv", dimension: "APPEARANCE" },
];

export type DayRow = { date: Date; clicks: number; impressions: number; position: number };
export type ReportRow = { key: string; clicks: number; impressions: number; position: number };

export type ParsedExport = {
  periodStart: Date;
  periodEnd: Date;
  days: DayRow[];
  reports: Partial<Record<Dimension, ReportRow[]>>;
  warnings: string[];
};

export class ExportError extends Error {}

const MAX_ENTRIES = 40;
const MAX_FILE_BYTES = 20_000_000;
const MAX_TOTAL_BYTES = 60_000_000;
const MAX_KEY = 2000;
const MAX_DAYS = 366 * 6;
const DAY_MS = 86_400_000;

const decoder = new TextDecoder("utf-8");

/** Unzip safely: count and size limits are checked from the zip's own headers before anything is inflated. */
export function readZip(buf: Uint8Array): Map<string, string> {
  let total = 0;
  let entries = 0;
  const files = new Map<string, string>();
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(buf, {
      filter(file) {
        entries++;
        if (entries > MAX_ENTRIES) throw new ExportError("That zip has too many files to be a Search Console export.");
        if (file.name.endsWith("/") || !/\.csv$/i.test(file.name)) return false;
        if (file.originalSize > MAX_FILE_BYTES) throw new ExportError("A file inside the zip is too large.");
        total += file.originalSize;
        if (total > MAX_TOTAL_BYTES) throw new ExportError("The zip is too large once unpacked.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ExportError) throw e;
    throw new ExportError("That file is not a valid zip. Upload the .zip that Search Console's Export button gives you.");
  }
  for (const [path, data] of Object.entries(raw)) {
    const base = path.split("/").pop()!.toLowerCase();
    files.set(base, decoder.decode(data));
  }
  return files;
}

function table(text: string, what: string): { header: string[]; rows: string[][] } {
  const parsed = parseCsv(text);
  if (parsed.error) throw new ExportError(`${what}: ${parsed.error}`);
  const [header, ...rows] = parsed.rows;
  if (!header) throw new ExportError(`${what} is empty.`);
  return { header: header.map((h) => h.trim()), rows };
}

const col = (header: string[], name: string) => header.findIndex((h) => h.toLowerCase() === name);

function int(raw: string, what: string, line: number): number {
  const s = raw.trim().replace(/,/g, "");
  if (!/^\d{1,12}$/.test(s)) throw new ExportError(`${what}, line ${line}: “${raw}” is not a whole number.`);
  return Number(s);
}
function pos(raw: string, what: string, line: number): number {
  const s = raw.trim().replace(/,/g, "");
  const n = Number(s);
  if (s === "" || !Number.isFinite(n) || n < 0 || n > 10_000) throw new ExportError(`${what}, line ${line}: “${raw}” is not a valid position.`);
  return n;
}

function parseDay(raw: string, line: number): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!m || !d || d.getUTCMonth() !== +m[2] - 1) throw new ExportError(`Chart, line ${line}: “${raw}” is not a date (expected YYYY-MM-DD).`);
  return d;
}

export function parseExport(files: Map<string, string>, now = new Date()): ParsedExport {
  const warnings: string[] = [];

  // Filters: refuse anything but a plain web-search export, so totals are never mixed with a filtered slice.
  const filters = files.get("filters.csv");
  if (filters) {
    const { rows } = table(filters, "Filters");
    for (const [name, value] of rows) {
      const n = (name ?? "").trim().toLowerCase();
      if (n === "date" || n === "") continue;
      if (n === "search type") {
        if (!/^web/i.test((value ?? "").trim())) throw new ExportError(`This export is for “${value}” search. Only Web (text-based) exports are supported. Export the Web report.`);
        continue;
      }
      throw new ExportError(`This export is filtered by ${name} (${value}). Remove the filter in Search Console and export again, so the totals are for the whole site.`);
    }
  }

  const chartText = files.get("chart.csv");
  if (!chartText) throw new ExportError("This zip has no Chart.csv. Upload the zip from Search Console's Performance report (Export, Download CSV).");
  const chart = table(chartText, "Chart.csv");
  const rangeCol = col(chart.header, "date range");
  const ci = { date: rangeCol >= 0 ? rangeCol : col(chart.header, "date"), clicks: col(chart.header, "clicks"), impr: col(chart.header, "impressions"), pos: col(chart.header, "position") };
  if (Object.values(ci).some((i) => i < 0)) {
    throw new ExportError("Chart.csv needs the columns Date, Clicks, Impressions and Position (English export, without date comparison).");
  }

  const seen = new Set<number>();
  const days: DayRow[] = [];
  const check = (date: Date, raw: string, line: number) => {
    if (seen.has(date.getTime())) throw new ExportError(`Chart.csv lists ${raw} more than once.`);
    seen.add(date.getTime());
    if (date.getTime() > now.getTime() + 2 * DAY_MS) throw new ExportError(`Chart.csv, line ${line}: ${raw} is in the future.`);
    if (date.getUTCFullYear() < 2005) throw new ExportError(`Chart.csv, line ${line}: ${raw} is too long ago.`);
  };
  let spread = 0;
  chart.rows.forEach((r, i) => {
    const line = i + 2;
    const raw = r[ci.date] ?? "";
    const range = /^(\d{4}-\d{2}-\d{2})\s+-\s+(\d{4}-\d{2}-\d{2})$/.exec(raw.trim());
    const clicks = int(r[ci.clicks] ?? "", "Chart.csv", line), impressions = int(r[ci.impr] ?? "", "Chart.csv", line), position = pos(r[ci.pos] ?? "", "Chart.csv", line);
    if (!range) {
      const date = parseDay(raw, line);
      check(date, raw, line);
      days.push({ date, clicks, impressions, position });
      return;
    }
    // A long export is grouped by month: share each month's totals evenly over its days (whole numbers adding up exactly).
    const from = parseDay(range[1], line), to = parseDay(range[2], line);
    const n = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (n < 1 || n > 400) throw new ExportError(`Chart.csv, line ${line}: “${raw}” is not a usable date range.`);
    const split = (v: number, k: number) => Math.floor(v / n) + (k < v - Math.floor(v / n) * n ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const date = new Date(from.getTime() + k * DAY_MS);
      check(date, range[1], line);
      days.push({ date, clicks: split(clicks, k), impressions: split(impressions, k), position });
    }
    if (n > 1) spread++;
  });
  if (spread) warnings.push(`Chart.csv is grouped by month (${spread} periods), so each month's clicks and impressions are shared evenly across its days. For a real daily line, export a shorter range (about 3 months or less) from Search Console.`);
  if (!days.length) throw new ExportError("Chart.csv has no rows.");
  if (days.length > MAX_DAYS) throw new ExportError("Chart.csv covers too many days.");
  days.sort((a, b) => a.date.getTime() - b.date.getTime());
  const periodStart = days[0].date;
  const periodEnd = days[days.length - 1].date;
  const span = Math.round((periodEnd.getTime() - periodStart.getTime()) / DAY_MS) + 1;
  if (span !== days.length) warnings.push(`Chart.csv has ${days.length} days but covers ${span}. Days Search Console had no data for are left empty.`);

  const reports: ParsedExport["reports"] = {};
  for (const { name, dimension } of FILES) {
    const text = files.get(name);
    if (!text) {
      warnings.push(`${name} was not in the zip and was skipped.`);
      continue;
    }
    const t = table(text, name);
    const idx = { clicks: col(t.header, "clicks"), impr: col(t.header, "impressions"), pos: col(t.header, "position") };
    if (Object.values(idx).some((i) => i < 0)) throw new ExportError(`${name} needs the columns Clicks, Impressions and Position.`);
    const keys = new Set<string>();
    const rows: ReportRow[] = [];
    let dup = 0;
    t.rows.forEach((r, i) => {
      const key = (r[0] ?? "").trim();
      if (!key) throw new ExportError(`${name}, line ${i + 2}: the first column is empty.`);
      if (key.length > MAX_KEY) throw new ExportError(`${name}, line ${i + 2}: the value is too long.`);
      if (keys.has(key)) {
        dup++;
        return;
      }
      keys.add(key);
      rows.push({ key, clicks: int(r[idx.clicks] ?? "", name, i + 2), impressions: int(r[idx.impr] ?? "", name, i + 2), position: pos(r[idx.pos] ?? "", name, i + 2) });
    });
    if (dup) warnings.push(`${name} listed ${dup} value(s) twice; the first was kept.`);
    reports[dimension] = rows;
  }

  return { periodStart, periodEnd, days, reports, warnings };
}

export const parseExportZip = (buf: Uint8Array, now = new Date()) => parseExport(readZip(buf), now);
