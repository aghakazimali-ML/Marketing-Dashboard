import { parseCsv } from "@/lib/manual/csv";

/** Reads the one-metric-per-file daily CSVs that Meta Business Suite exports (Insights → Export data). */

export class FacebookError extends Error {}

export const MAX_FACEBOOK_FILES = 10;
export const MAX_FACEBOOK_BYTES = 1_000_000;
const MAX_DAYS = 800;
const MAX_POSTS = 2000;

export type DayColumn = "impressions" | "profileVisits" | "clicks" | "newFollowers" | "engagement" | "reach";
export const COLUMNS: DayColumn[] = ["impressions", "profileVisits", "clicks", "newFollowers", "engagement", "reach"];

/** Title on the second line of each file → the daily column it fills. */
const TITLES: Record<string, { col: DayColumn; label: string }> = {
  views: { col: "impressions", label: "Views" },
  "facebook visits": { col: "profileVisits", label: "Page visits" },
  "instagram profile visits": { col: "profileVisits", label: "Profile visits" },
  visits: { col: "profileVisits", label: "Page visits" },
  "facebook link clicks": { col: "clicks", label: "Link clicks" },
  "instagram link clicks": { col: "clicks", label: "Link clicks" },
  "link clicks": { col: "clicks", label: "Link clicks" },
  "facebook follows": { col: "newFollowers", label: "New follows" },
  "instagram follows": { col: "newFollowers", label: "New follows" },
  follows: { col: "newFollowers", label: "New follows" },
  "content interactions": { col: "engagement", label: "Content interactions" },
  interactions: { col: "engagement", label: "Content interactions" },
  reach: { col: "reach", label: "Reach" },
};

/** Meta saves these CSVs as UTF-16 with a byte-order mark; plain UTF-8 is also accepted. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  return new TextDecoder("utf-8").decode(bytes);
}

export type PostRow = { externalId: string; title: string; content: string; permalink: string | null; publishedAt: Date; postType: string; views: number | null; reach: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; clicks: number | null; engagementRate: number | null; ctr: number | null };

export type ParsedFacebook = {
  posts: PostRow[];
  /** Date the lifetime post counters are stored under (the end of the exported range). */
  asOf: Date;
  files: { name: string; label: string; days: number; total: number }[];
  days: ({ date: Date } & Record<DayColumn, number | null>)[];
  periodStart: Date;
  periodEnd: Date;
  warnings: string[];
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00)?$/;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Jan-01-2026_Dec-21-2026_…" in the post export's file name → the end date. */
function fileEnd(name: string): Date | null {
  const m = /([A-Za-z]{3})-(\d{2})-(\d{4})_([A-Za-z]{3})-(\d{2})-(\d{4})/.exec(name);
  const mo = m ? MONTHS.indexOf(m[4].toLowerCase()) : -1;
  if (!m || mo < 0) return null;
  const t = Date.UTC(Number(m[6]), mo, Number(m[5]));
  return Number.isNaN(t) ? null : new Date(t);
}

const num = (s: string | undefined) => {
  const t = (s ?? "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 2_000_000_000 ? Math.round(n) : null;
};
const pct = (a: number | null, b: number | null) => (a !== null && b ? Math.round((a / b) * 10000) / 100 : null);

/** Meta Business Suite "Content" export: one row per post, lifetime counters. */
function parsePosts(name: string, rows: string[][], skipped: string[]): PostRow[] {
  const head = rows[0].map((h) => h.trim());
  const col = (h: string) => head.indexOf(h);
  const need = ["Post ID", "Publish time", "Views"];
  for (const h of need) if (col(h) < 0) throw new FacebookError(`${name}: the "${h}" column was not found.`);
  const body = rows.slice(1);
  if (body.length > MAX_POSTS) throw new FacebookError(`${name}: too many posts (limit ${MAX_POSTS}).`);
  const get = (r: string[], ...hs: string[]) => { const h = hs.find((x) => col(x) >= 0); return h ? r[col(h)] : undefined; };
  const out: PostRow[] = [];
  const seen = new Set<string>();
  // Instagram exports can include posts of other accounts (collabs); keep the account with the most posts.
  const acct = col("Account username");
  let keep = body;
  if (acct >= 0) {
    const counts = new Map<string, number>();
    for (const r of body) counts.set((r[acct] ?? "").trim(), (counts.get((r[acct] ?? "").trim()) ?? 0) + 1);
    const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    keep = body.filter((r) => (r[acct] ?? "").trim() === main);
    if (keep.length < body.length) skipped.push(`${body.length - keep.length} post${body.length - keep.length === 1 ? "" : "s"} from other accounts (${[...counts.keys()].filter((k) => k !== main).join(", ")}) were left out.`);
  }
  for (const r of keep) {
    const id = (get(r, "Post ID") ?? "").trim();
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2}))?$/.exec((get(r, "Publish time") ?? "").trim());
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(id) || !m) throw new FacebookError(`${name}: unexpected row "${id.slice(0, 30)}" (expected a post ID and a MM/DD/YYYY publish time).`);
    if (seen.has(id)) throw new FacebookError(`${name}: post ${id} appears twice.`);
    seen.add(id);
    const publishedAt = new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), Number(m[4] ?? 0), Number(m[5] ?? 0)));
    if (Number.isNaN(publishedAt.getTime())) throw new FacebookError(`${name}: invalid date "${m[0]}".`);
    const permalink = (get(r, "Permalink") ?? "").trim();
    const kind = (get(r, "Post type", "Media type") ?? "").trim().toLowerCase().replace(/^ig /, "");
    const postType = kind === "photos" || kind === "image" ? "photo" : kind === "reel" ? "reel" : kind === "carousel" ? "carousel" : kind === "links" ? "link" : kind === "videos" || kind === "live" ? (permalink.includes("/reel") ? "reel" : "video") : "post";
    const desc = (get(r, "Description") ?? "").trim();
    const title = ((get(r, "Title") ?? "").trim() || desc).split("\n")[0].slice(0, 140);
    const views = num(get(r, "Views"));
    const likes = num(get(r, "Reactions", "Likes"));
    const comments = num(get(r, "Comments"));
    const shares = num(get(r, "Shares"));
    const clicks = num(get(r, "Total clicks", "Link clicks"));
    const saves = num(get(r, "Saves"));
    const interactions = num(get(r, "Reactions, comments and shares", "Interactions")) ?? (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0);
    out.push({ externalId: id, title, content: desc.slice(0, 3000), permalink: /^https:\/\//.test(permalink) ? permalink.slice(0, 500) : null, publishedAt, postType, views, reach: num(get(r, "Viewers", "Reach")), likes, comments, shares, saves, clicks, engagementRate: pct(interactions, views), ctr: pct(clicks, views) });
  }
  if (!out.length) throw new FacebookError(`${name}: no posts found.`);
  return out;
}

export function parseFacebookCsvs(inputs: { name: string; text: string }[]): ParsedFacebook {
  if (!inputs.length) throw new FacebookError("Choose the Facebook .csv files.");
  if (inputs.length > MAX_FACEBOOK_FILES) throw new FacebookError(`Upload at most ${MAX_FACEBOOK_FILES} files at once.`);
  const byDate = new Map<number, Record<DayColumn, number | null>>();
  const seen = new Set<DayColumn>();
  let negatives = 0;
  const files: ParsedFacebook["files"] = [];
  const posts = new Map<string, PostRow>();
  const postWarnings: string[] = [];
  let asOf: Date | null = null;

  for (const { name, text } of inputs) {
    const parsed = parseCsv(text);
    if (parsed.error) throw new FacebookError(`${name}: ${parsed.error}`);
    const rows = parsed.rows.filter((r) => r.some((c) => c.trim()) && !/^sep=/i.test(r[0] ?? ""));
    if ((rows[0]?.[0] ?? "").trim() === "Post ID") {
      const got = parsePosts(name, rows, postWarnings);
      for (const p of got) posts.set(p.externalId, p);
      asOf = fileEnd(name) ?? asOf;
      files.push({ name, label: "Posts", days: 0, total: got.length });
      continue;
    }
    const title = (rows[0]?.[0] ?? "").trim();
    const meta = TITLES[title.toLowerCase()];
    if (!meta) throw new FacebookError(`${name}: "${title.slice(0, 40)}" is not a metric this importer knows (Views, Visits, Link clicks, Follows, Interactions, Reach).`);
    if ((rows[1]?.[0] ?? "").trim() !== "Date") throw new FacebookError(`${name}: expected a Date column.`);
    if (seen.has(meta.col)) throw new FacebookError(`${name}: ${meta.label} is in two of the files.`);
    seen.add(meta.col);
    const data = rows.slice(2);
    if (data.length > MAX_DAYS) throw new FacebookError(`${name}: too many days.`);
    let total = 0;
    const own = new Set<number>();
    for (const r of data) {
      const m = DATE.exec((r[0] ?? "").trim());
      const raw = (r[1] ?? "").trim();
      if (!m || !/^-?\d+$/.test(raw)) throw new FacebookError(`${name}: unexpected row "${(r[0] ?? "").slice(0, 30)}, ${raw.slice(0, 20)}".`);
      const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (Number.isNaN(t) || new Date(t).getUTCDate() !== Number(m[3])) throw new FacebookError(`${name}: invalid date "${m[0]}".`);
      if (own.has(t)) throw new FacebookError(`${name}: ${m[0].slice(0, 10)} appears twice.`);
      own.add(t);
      let v = Number(raw);
      if (v < 0) {
        negatives++;
        v = 0;
      }
      if (v > 2_000_000_000) throw new FacebookError(`${name}: a value is too large.`);
      total += v;
      const day = byDate.get(t) ?? { impressions: null, profileVisits: null, clicks: null, newFollowers: null, engagement: null, reach: null };
      day[meta.col] = v;
      byDate.set(t, day);
    }
    if (!own.size) throw new FacebookError(`${name}: no days found.`);
    files.push({ name, label: meta.label, days: own.size, total });
  }

  const times = [...byDate.keys()].sort((a, b) => a - b);
  const postList = [...posts.values()].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
  const warnings: string[] = [];
  // Follows files list only the days that had a follow; the days left out had none.
  if (seen.has("newFollowers")) {
    const first = Math.min(...[...byDate].filter(([, d]) => d.newFollowers !== null).map(([t]) => t));
    let filled = 0;
    for (const [t, d] of byDate) if (t > first && d.newFollowers === null) { d.newFollowers = 0; filled++; }
    if (filled) warnings.push(`${filled} days after the first follow that the Follows file leaves out were counted as 0.`);
  }
  if (negatives) warnings.push(`${negatives} negative value${negatives === 1 ? "" : "s"} (Meta corrections) were counted as 0.`);
  const days = times.map((t) => ({ date: new Date(t), ...byDate.get(t)! }));
  const span = times.length ? Math.round((times[times.length - 1] - times[0]) / 86_400_000) + 1 : 0;
  if (days.length < span) warnings.push(`Only ${days.length} of the ${span} days in this period have values.`);
  if (days.length) warnings.push("Meta exports one number per day for each metric; there is no running follower total in these files, so Followers stays empty.");
  warnings.push(...postWarnings);
  if (postList.length) warnings.push("Post numbers are Meta's lifetime totals for each post, stored as of the end of the exported range.");
  const first = days[0]?.date ?? postList[0].publishedAt;
  const last = days.length ? days[days.length - 1].date : postList[postList.length - 1].publishedAt;
  const today = new Date(new Date().toISOString().slice(0, 10));
  return { files, days, posts: postList, asOf: asOf ?? today, periodStart: first, periodEnd: last, warnings };
}
