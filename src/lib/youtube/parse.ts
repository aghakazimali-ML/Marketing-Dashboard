import { unzipSync } from "fflate";
import { parseCsv } from "@/lib/manual/csv";

/** YouTube Studio "Export current view" zips: Table data.csv (whole period), Totals.csv (one number per day), Chart data.csv (ignored). */

export class YoutubeError extends Error {}

export const MAX_YOUTUBE_FILES = 6;
export const MAX_YOUTUBE_BYTES = 8_000_000;
const MAX_DAYS = 800;
const MAX_ROWS = 2000;

export const YT_KINDS = [
  "YT_VIEWS_BY_SOURCE", "YT_WATCH_HOURS_BY_SOURCE", "YT_AVG_SEC_BY_SOURCE", "YT_IMPRESSIONS_BY_SOURCE", "YT_CTR_BY_SOURCE",
  "YT_VIEWS_BY_COUNTRY", "YT_WATCH_HOURS_BY_COUNTRY", "YT_AVG_SEC_BY_COUNTRY",
  "YT_WATCH_HOURS_BY_VIDEO", "YT_AVG_SEC_BY_VIDEO", "YT_SUBS_GAINED_BY_VIDEO", "YT_SUBS_LOST_BY_VIDEO", "YT_VIEWS_BY_VIDEO",
  "YT_TOTALS",
] as const;
export type YtKind = (typeof YT_KINDS)[number];

export type VideoRow = { externalId: string; title: string; publishedAt: Date; views: number | null; likes: number | null; comments: number | null; shares: number | null; impressions: number | null; ctr: number | null; engagementRate: number | null };
export type DailyCol = "videoViews" | "watchTimeMin" | "newFollowers" | "likes" | "comments" | "shares" | "avgViewDurSec" | "impressions";
/** Header of a Totals.csv metric column → the daily column it fills (and how to convert it). */
const DAILY: Record<string, { col: DailyCol; label: string; mul?: number; time?: boolean; signed?: boolean; int?: boolean }> = {
  Views: { col: "videoViews", label: "Views", int: true },
  "Watch time (hours)": { col: "watchTimeMin", label: "Watch time", mul: 60 },
  Subscribers: { col: "newFollowers", label: "Subscribers", signed: true, int: true },
  Likes: { col: "likes", label: "Likes", signed: true, int: true },
  Comments: { col: "comments", label: "Comments", int: true },
  Shares: { col: "shares", label: "Shares", int: true },
  "Average view duration": { col: "avgViewDurSec", label: "Average view duration", time: true },
  Impressions: { col: "impressions", label: "Impressions", int: true },
};
export type DayRow = { date: Date } & Partial<Record<DailyCol, number>>;
export type BreakdownRow = { date: Date; dimension: "SOURCE" | "COUNTRY"; key: string; value: number };

export type ParsedYoutube = {
  files: { name: string; label: string; rows: number }[];
  days: DayRow[];
  breakdown: BreakdownRow[];
  dailyMetrics: string[];
  videos: VideoRow[];
  stats: Partial<Record<YtKind, { key: string; value: number }[]>>;
  periodStart: Date;
  periodEnd: Date;
  warnings: string[];
};

const wanted = new Set(["table data.csv", "totals.csv", "chart data.csv"]);
const decoder = new TextDecoder("utf-8");

function readZip(name: string, buf: Uint8Array): Map<string, string> {
  let entries = 0;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(buf, {
      filter(f) {
        if (++entries > 10) throw new YoutubeError(`${name}: too many files for a YouTube export.`);
        if (!wanted.has(f.name.split("/").pop()!.toLowerCase())) return false;
        if (f.originalSize > 1_000_000) throw new YoutubeError(`${name}: a file inside the zip is too large.`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof YoutubeError) throw e;
    throw new YoutubeError(`${name}: that is not a valid zip. Upload the .zip that YouTube Studio's Export gives you.`);
  }
  return new Map(Object.entries(raw).map(([p, d]) => [p.split("/").pop()!.toLowerCase(), decoder.decode(d)]));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const num = (s: string | undefined) => {
  const t = (s ?? "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 2_000_000_000 ? n : null;
};
/** "0:03:20" → 200 seconds. */
const dur = (s: string | undefined) => {
  const m = /^(\d+):(\d{2}):(\d{2})$/.exec((s ?? "").trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

function table(name: string, text: string, maxRows = MAX_ROWS) {
  const p = parseCsv(text, 20_000);
  if (p.error) throw new YoutubeError(`${name}: ${p.error}`);
  const [head, ...rows] = p.rows.filter((r) => r.some((c) => c.trim()));
  if (!head) throw new YoutubeError(`${name}: the table is empty.`);
  if (rows.length > maxRows) throw new YoutubeError(`${name}: too many rows.`);
  const header = head.map((h) => h.trim());
  return { header, rows, col: (h: string) => header.indexOf(h) };
}

export function parseYoutubeZips(inputs: { name: string; bytes: Uint8Array }[]): ParsedYoutube {
  if (!inputs.length) throw new YoutubeError("Choose the YouTube .zip files.");
  if (inputs.length > MAX_YOUTUBE_FILES) throw new YoutubeError(`Upload at most ${MAX_YOUTUBE_FILES} files at once.`);
  const stats: ParsedYoutube["stats"] = {};
  const put = (k: YtKind, key: string, value: number | null) => { if (value !== null) (stats[k] ??= []).push({ key, value }); };
  const files: ParsedYoutube["files"] = [];
  const dayMap = new Map<number, Partial<Record<DailyCol, number>>>();
  const breakdown: BreakdownRow[] = [];
  const dailyMetrics = new Set<string>();
  const videos: VideoRow[] = [];
  const seen = new Set<string>();
  const warnings: string[] = [];

  for (const { name, bytes } of inputs) {
    const zip = readZip(name, bytes);
    const tableText = zip.get("table data.csv");
    if (!tableText) throw new YoutubeError(`${name}: no "Table data.csv" inside. Export from YouTube Studio → Analytics → Advanced mode.`);
    const t = table(name, tableText);
    const first = t.header[0];
    const kind = first === "Traffic source" ? "source" : first === "Geography" ? "country" : first === "Content" ? "video" : null;
    if (!kind) throw new YoutubeError(`${name}: "${first.slice(0, 30)}" is not a report this importer knows (Content, Traffic source, Geography).`);
    if (seen.has(kind)) throw new YoutubeError(`${name}: the ${kind} report is in two of the files.`);
    seen.add(kind);
    const label = kind === "source" ? "Traffic source" : kind === "country" ? "Geography" : "Content";
    const body = t.rows.filter((r) => (r[0] ?? "").trim() !== "Total");
    const total = t.rows.find((r) => (r[0] ?? "").trim() === "Total");

    if (kind === "video") {
      const c = (h: string) => t.col(h);
      if (c("Video title") < 0 || c("Views") < 0) throw new YoutubeError(`${name}: the Video title or Views column was not found.`);
      for (const r of body) {
        const id = (r[0] ?? "").trim();
        const d = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec((r[c("Video publish time")] ?? "").trim());
        const mo = d ? MONTHS.indexOf(d[1].toLowerCase()) : -1;
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !d || mo < 0) throw new YoutubeError(`${name}: unexpected row "${id.slice(0, 30)}".`);
        const g = (h: string) => num(r[c(h)]);
        const views = g("Views"), likes = g("Likes"), comments = g("Comments added") ?? g("Comments"), shares = g("Shares"), impressions = g("Thumbnail impressions");
        videos.push({
          externalId: id, title: (r[c("Video title")] ?? "").trim().slice(0, 140) || id,
          publishedAt: new Date(Date.UTC(Number(d[3]), mo, Number(d[2]))),
          views: views === null ? null : Math.round(views), likes: likes === null ? null : Math.round(likes), comments: comments === null ? null : Math.round(comments), shares: shares === null ? null : Math.round(shares),
          impressions: impressions === null ? null : Math.round(impressions), ctr: g("Thumbnail click-through rate (%)"),
          engagementRate: views ? Math.round((((likes ?? 0) + (shares ?? 0)) / views) * 10000) / 100 : null,
        });
        put("YT_VIEWS_BY_VIDEO", id, views);
        put("YT_WATCH_HOURS_BY_VIDEO", id, g("Watch time (hours)"));
        put("YT_AVG_SEC_BY_VIDEO", id, dur(r[c("Average view duration")]));
        put("YT_SUBS_GAINED_BY_VIDEO", id, g("Subscribers gained"));
        put("YT_SUBS_LOST_BY_VIDEO", id, g("Subscribers lost"));
      }
      if (total) {
        const g = (h: string) => num(total[c(h)]);
        put("YT_TOTALS", "Subscribers gained", g("Subscribers gained"));
        put("YT_TOTALS", "Subscribers lost", g("Subscribers lost"));
        put("YT_TOTALS", "Likes", g("Likes"));
        put("YT_TOTALS", "Shares", g("Shares"));
        put("YT_TOTALS", "Comments", g("Comments added") ?? g("Comments"));
        put("YT_TOTALS", "Stayed to watch (%)", g("Stayed to watch (%)"));
      }
      files.push({ name, label, rows: videos.length });
    } else {
      const c = (h: string) => t.col(h);
      if (c("Views") < 0) throw new YoutubeError(`${name}: the Views column was not found.`);
      const [vk, wk, ak] = kind === "source" ? (["YT_VIEWS_BY_SOURCE", "YT_WATCH_HOURS_BY_SOURCE", "YT_AVG_SEC_BY_SOURCE"] as const) : (["YT_VIEWS_BY_COUNTRY", "YT_WATCH_HOURS_BY_COUNTRY", "YT_AVG_SEC_BY_COUNTRY"] as const);
      for (const r of body) {
        const key = (r[0] ?? "").trim().slice(0, 80);
        if (!key) continue;
        put(vk, key, num(r[c("Views")]));
        put(wk, key, num(r[c("Watch time (hours)")]));
        put(ak, key, dur(r[c("Average view duration")]));
        if (kind === "source") {
          put("YT_IMPRESSIONS_BY_SOURCE", key, num(r[c("Thumbnail impressions")]));
          put("YT_CTR_BY_SOURCE", key, num(r[c("Thumbnail click-through rate (%)")]));
        }
      }
      if (total && kind === "source") {
        put("YT_TOTALS", "Views", num(total[c("Views")]));
        put("YT_TOTALS", "Watch time (hours)", num(total[c("Watch time (hours)")]));
        put("YT_TOTALS", "Average view duration (sec)", dur(total[c("Average view duration")]));
        put("YT_TOTALS", "Thumbnail impressions", num(total[c("Thumbnail impressions")]));
        put("YT_TOTALS", "Thumbnail click-through rate (%)", num(total[c("Thumbnail click-through rate (%)")]));
      }
      files.push({ name, label, rows: body.length });
    }

    // Totals.csv: Date + one metric (whichever was selected on the chart in Studio).
    const tot = zip.get("totals.csv");
    if (tot) {
      const tt = table(name, tot);
      const meta = DAILY[tt.header[1] ?? ""];
      if (tt.col("Date") === 0 && meta) {
        if (tt.rows.length > MAX_DAYS) throw new YoutubeError(`${name}: too many days.`);
        dailyMetrics.add(meta.label);
        for (const r of tt.rows) {
          const m = DATE.exec((r[0] ?? "").trim());
          const raw = (r[1] ?? "").trim();
          const v = meta.time ? dur(raw) : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
          if (!m || v === null || (!meta.signed && v < 0) || v > 2_000_000_000) throw new YoutubeError(`${name}: unexpected daily row "${(r[0] ?? "").slice(0, 30)}, ${raw.slice(0, 20)}".`);
          const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          if (new Date(ms).getUTCDate() !== Number(m[3])) throw new YoutubeError(`${name}: invalid date "${m[0]}".`);
          const day = dayMap.get(ms) ?? {};
          const val = meta.int ? Math.round(v) : v * (meta.mul ?? 1);
          if (day[meta.col] !== undefined && day[meta.col] !== val) warnings.push(`${name}: ${meta.label} for ${m[0]} differs from another file; the later one is used.`);
          day[meta.col] = val;
          dayMap.set(ms, day);
        }
      }
    }

    // Chart data.csv of the Traffic source / Geography reports: views per day per source or country.
    const chart = zip.get("chart data.csv");
    if (chart && kind !== "video") {
      const ct = table(name, chart, 20_000);
      const dim = kind === "source" ? "SOURCE" : "COUNTRY";
      const vi = ct.col("Views");
      if (ct.header[0] === "Date" && ct.header[1] === first && vi >= 0) {
        if (ct.rows.length > 20_000) throw new YoutubeError(`${name}: too many chart rows.`);
        for (const r of ct.rows) {
          const m = DATE.exec((r[0] ?? "").trim());
          const v = num(r[vi]);
          const key = (r[1] ?? "").trim().slice(0, 80);
          if (!m || v === null || !key) throw new YoutubeError(`${name}: unexpected chart row "${(r[0] ?? "").slice(0, 30)}".`);
          breakdown.push({ date: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), dimension: dim, key, value: Math.round(v) });
        }
      }
    }
  }

  const times = [...dayMap.keys()].sort((a, b) => a - b);
  const days: DayRow[] = times.map((t) => ({ date: new Date(t), ...dayMap.get(t)! }));
  if (!days.length && !videos.length) throw new YoutubeError("These files hold no daily views and no videos.");
  const pubs = videos.map((v) => v.publishedAt.getTime());
  const periodStart = days[0]?.date ?? new Date(Math.min(...pubs));
  const periodEnd = days.length ? days[days.length - 1].date : new Date(Math.max(...pubs));
  if (videos.some((v) => v.publishedAt > periodEnd)) warnings.push("Some videos show a publish date after the end of the period (scheduled or re-dated); they are kept as exported.");
  const missing = ["Watch time", "Subscribers", "Likes", "Average view duration"].filter((m) => !dailyMetrics.has(m));
  if (missing.length) warnings.push(`These files hold daily ${[...dailyMetrics].join(", ") || "numbers"} only. ${missing.join(", ")} are in the period report; export each metric from Studio's chart to get them by day.`);
  return { files, days, breakdown, dailyMetrics: [...dailyMetrics], videos, stats, periodStart, periodEnd, warnings };
}
