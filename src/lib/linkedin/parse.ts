import { unzipSync } from "fflate";
import * as XLSX from "@e965/xlsx";
import { AUDIENCE_DIMENSIONS, AUDIENCE_LABEL, type AudienceDimension } from "@/lib/linkedin/labels";

/**
 * LinkedIn page analytics exports (.xls): for each page a "content" file (Metrics + All posts) and a "followers" file
 * (New followers + Location / Job function / Seniority / Industry / Company size). One zip holds one folder per page.
 */
export class LinkedInError extends Error {}

export const MAX_LINKEDIN_BYTES = 25_000_000;
const MAX_ENTRIES = 40;
const MAX_FILE_BYTES = 8_000_000;
const MAX_TOTAL_BYTES = 60_000_000;
const MAX_POSTS = 5000;
const MAX_DAYS = 800;

export type DayRow = { date: Date; impressions: number; reach: number; clicks: number; likes: number; comments: number; shares: number; engagement: number; newFollowers: number | null };
export type PostRow = { externalId: string; permalink: string; title: string; content: string; publishedAt: Date; postType: string; sponsored: boolean; impressions: number | null; views: number | null; clicks: number | null; likes: number | null; comments: number | null; shares: number | null; engagementRate: number | null; ctr: number | null };
export type Region = {
  region: string;
  periodStart: Date;
  periodEnd: Date;
  days: DayRow[];
  posts: PostRow[];
  audience: Partial<Record<AudienceDimension, { key: string; followers: number }[]>>;
  /** LinkedIn sometimes corrects counts downwards; those cells are read as 0. */
  adjustedCells: number;
  warnings: string[];
};
export type ParsedLinkedIn = { regions: Region[]; warnings: string[] };

type Sheet = string[][];
const SHEET_FOR: Record<string, AudienceDimension> = Object.fromEntries(AUDIENCE_DIMENSIONS.map((d) => [AUDIENCE_LABEL[d].toLowerCase(), d]));

function readBook(data: Uint8Array, what: string) {
  try {
    return XLSX.read(data, { type: "array", dense: true });
  } catch {
    throw new LinkedInError(`${what} could not be read as an Excel file.`);
  }
}
const sheetRows = (wb: XLSX.WorkBook, name: string): Sheet | null => {
  const key = wb.SheetNames.find((n) => n.trim().toLowerCase() === name.toLowerCase());
  if (!key) return null;
  return XLSX.utils.sheet_to_json<string[]>(wb.Sheets[key], { header: 1, raw: false, defval: "", blankrows: false }).map((r) => r.map((c) => String(c ?? "").trim()));
};

/** "12/20/2025" (US order, UTC) → Date. */
const usDate = (s: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
  return d.getUTCMonth() === +m[1] - 1 && d.getUTCDate() === +m[2] ? d : null;
};

function withHeader(rows: Sheet, first: string, what: string) {
  const i = rows.findIndex((r) => r[0]?.toLowerCase() === first.toLowerCase());
  if (i < 0) throw new LinkedInError(`${what}: the "${first}" column was not found.`);
  const header = rows[i].map((h) => h.toLowerCase());
  const col = (name: string) => header.indexOf(name.toLowerCase());
  return { rows: rows.slice(i + 1), col };
}

const intCell = (s: string | undefined, counters?: { adjusted: number }): number | null => {
  const v = (s ?? "").trim();
  if (v === "") return null;
  const n = Number(v.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  if (n < 0) {
    if (counters) counters.adjusted++;
    return 0;
  }
  return Math.round(n);
};
const ratioCell = (s: string | undefined) => {
  const n = Number((s ?? "").trim());
  return (s ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n * 10000) / 100 : null;
};

function parseMetrics(rows: Sheet, region: string, counters: { adjusted: number }): DayRow[] {
  const { rows: body, col } = withHeader(rows, "Date", `${region} content (Metrics)`);
  const need = (n: string) => {
    const c = col(n);
    if (c < 0) throw new LinkedInError(`${region} content (Metrics): the "${n}" column was not found.`);
    return c;
  };
  const c = { imp: need("Impressions (total)"), uniq: need("Unique impressions (organic)"), clk: need("Clicks (total)"), rea: need("Reactions (total)"), com: need("Comments (total)"), rep: need("Reposts (total)") };
  const out = new Map<number, DayRow>();
  for (const r of body) {
    if (!r[0]) continue;
    const date = usDate(r[0]);
    if (!date) throw new LinkedInError(`${region} content: "${r[0]}" is not a date (expected MM/DD/YYYY).`);
    if (out.has(date.getTime())) throw new LinkedInError(`${region} content: ${r[0]} appears twice.`);
    const g = (i: number) => intCell(r[i], counters) ?? 0;
    const d = { impressions: g(c.imp), reach: g(c.uniq), clicks: g(c.clk), likes: g(c.rea), comments: g(c.com), shares: g(c.rep) };
    out.set(date.getTime(), { date, ...d, engagement: d.likes + d.comments + d.shares + d.clicks, newFollowers: null });
    if (out.size > MAX_DAYS) throw new LinkedInError(`${region} content has too many days.`);
  }
  return [...out.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

function parseNewFollowers(rows: Sheet, region: string) {
  const { rows: body, col } = withHeader(rows, "Date", `${region} followers (New followers)`);
  const c = col("Total followers");
  if (c < 0) throw new LinkedInError(`${region} followers: the "Total followers" column was not found.`);
  const m = new Map<number, number>();
  for (const r of body) {
    const d = r[0] ? usDate(r[0]) : null;
    const v = intCell(r[c]);
    if (d && v !== null) m.set(d.getTime(), v);
  }
  return m;
}

const urnId = (link: string) => /(?:activity|ugcPost|share)[:-](\d{6,})/i.exec(link)?.[1] ?? null;

function parsePosts(rows: Sheet, region: string, warnings: string[]): PostRow[] {
  const { rows: body, col } = withHeader(rows, "Post title", `${region} content (All posts)`);
  const c = { link: col("Post link"), type: col("Post type"), created: col("Created date"), imp: col("Impressions"), views: col("Views"), clk: col("Clicks"), ctr: col("Click through rate (CTR)"), likes: col("Likes"), com: col("Comments"), rep: col("Reposts"), er: col("Engagement rate"), ctype: col("Content Type") };
  if (c.link < 0 || c.created < 0) throw new LinkedInError(`${region} content (All posts): the "Post link" or "Created date" column was not found.`);
  // A boosted post has an Organic, a Sponsored and a Total row. The Total row is the whole post; use it when present.
  const chosen = new Map<string, { r: string[]; sponsored: boolean }>();
  let skipped = 0;
  for (const r of body) {
    const link = r[c.link] ?? "";
    const id = urnId(link);
    if (!link || !id || !usDate(r[c.created] ?? "")) {
      if (r.some((x) => x)) skipped++;
      continue;
    }
    const kind = (r[c.type] ?? "").toLowerCase();
    const prev = chosen.get(id);
    if (!prev) chosen.set(id, { r, sponsored: kind === "sponsored" });
    else {
      if (kind === "sponsored") prev.sponsored = true;
      if (kind === "total") prev.r = r;
    }
  }
  if (chosen.size > MAX_POSTS) throw new LinkedInError(`${region} has too many posts.`);
  const out: PostRow[] = [];
  for (const [id, { r, sponsored }] of chosen) {
    const link = r[c.link];
    const text = r[0] ?? "";
    const firstLine = text.split(/\r?\n/).find((l) => l.trim())?.trim() ?? "";
    out.push({
      externalId: id,
      permalink: link.slice(0, 500),
      title: firstLine.slice(0, 140),
      content: text.slice(0, 3000),
      publishedAt: usDate(r[c.created])!,
      postType: (c.ctype >= 0 && r[c.ctype] ? r[c.ctype] : "post").toLowerCase().slice(0, 40),
      sponsored,
      impressions: intCell(r[c.imp]),
      views: intCell(r[c.views]),
      clicks: intCell(r[c.clk]),
      likes: intCell(r[c.likes]),
      comments: intCell(r[c.com]),
      shares: intCell(r[c.rep]),
      engagementRate: ratioCell(r[c.er]),
      ctr: ratioCell(r[c.ctr]),
    });
  }
  if (skipped) warnings.push(`${region}: ${skipped} post rows without a usable link or date were skipped.`);
  return out;
}

function parseAudience(wb: XLSX.WorkBook, asOf: Date, region: string) {
  void asOf;
  const out: Region["audience"] = {};
  for (const name of wb.SheetNames) {
    const dim = SHEET_FOR[name.trim().toLowerCase()];
    if (!dim) continue;
    const rows = sheetRows(wb, name) ?? [];
    const list = rows.slice(1).flatMap((r) => {
      const v = intCell(r[1]);
      return r[0] && v !== null ? [{ key: r[0].slice(0, 200), followers: v }] : [];
    });
    if (list.length) out[dim] = list;
  }
  if (!Object.keys(out).length) throw new LinkedInError(`${region} followers: no Location, Job function or other follower tables were found.`);
  return out;
}

export function parseLinkedInZip(buf: Uint8Array): ParsedLinkedIn {
  let entries = 0;
  let total = 0;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(buf, {
      filter(f) {
        entries++;
        if (entries > MAX_ENTRIES) throw new LinkedInError("That zip has too many files to be a LinkedIn export.");
        if (f.name.endsWith("/") || !/\.xls$/i.test(f.name) || f.name.includes("__MACOSX")) return false;
        if (f.originalSize > MAX_FILE_BYTES) throw new LinkedInError("A file inside the zip is too large.");
        total += f.originalSize;
        if (total > MAX_TOTAL_BYTES) throw new LinkedInError("The zip is too large once unpacked.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof LinkedInError) throw e;
    throw new LinkedInError("That file is not a valid zip. Zip the folder of LinkedIn .xls exports and upload it.");
  }

  // Group the two files of one page: by folder name, else by the file name before "_content_" / "_followers_".
  const groups = new Map<string, { content?: Uint8Array; followers?: Uint8Array }>();
  for (const [path, data] of Object.entries(raw)) {
    const parts = path.split("/");
    const base = parts.pop()!;
    const kind = /_content_/i.test(base) ? "content" : /_followers_/i.test(base) ? "followers" : null;
    if (!kind) continue;
    const region = (parts.pop() ?? base.split(/_(?:content|followers)_/i)[0]).trim().slice(0, 80);
    const g = groups.get(region) ?? {};
    g[kind] = data;
    groups.set(region, g);
  }
  if (!groups.size) throw new LinkedInError('No LinkedIn exports found. The zip should contain ".xls" files named like "..._content_..." and "..._followers_...".');

  const warnings: string[] = [];
  const regions: Region[] = [];
  for (const [region, g] of groups) {
    if (!g.content) throw new LinkedInError(`${region}: the "content" file is missing.`);
    const counters = { adjusted: 0 };
    const cb = readBook(g.content, `${region} content file`);
    const metrics = sheetRows(cb, "Metrics");
    if (!metrics) throw new LinkedInError(`${region}: the content file has no "Metrics" sheet.`);
    const days = parseMetrics(metrics, region, counters);
    if (!days.length) throw new LinkedInError(`${region}: the content file has no daily rows.`);
    const posts = parsePosts(sheetRows(cb, "All posts") ?? [], region, warnings);
    const periodStart = days[0].date;
    const periodEnd = days[days.length - 1].date;

    let audience: Region["audience"] = {};
    const rw: string[] = [];
    if (g.followers) {
      const fb = readBook(g.followers, `${region} followers file`);
      const nf = sheetRows(fb, "New followers");
      if (nf) {
        const m = parseNewFollowers(nf, region);
        for (const d of days) d.newFollowers = m.get(d.date.getTime()) ?? null;
      }
      audience = parseAudience(fb, periodEnd, region);
    } else rw.push("no followers file, so new followers and the follower breakdown are missing");
    if (counters.adjusted) rw.push(`${counters.adjusted} negative corrections from LinkedIn were read as 0`);
    regions.push({ region, periodStart, periodEnd, days, posts, audience, adjustedCells: counters.adjusted, warnings: rw });
  }
  regions.sort((a, b) => a.region.localeCompare(b.region));
  warnings.push("LinkedIn page exports have no running follower total per day, so only new followers per day and the latest breakdown are stored.");
  return { regions, warnings };
}
