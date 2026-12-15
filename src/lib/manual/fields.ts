/**
 * What can be typed in by hand, shared by the forms (client) and the API / CSV import (server).
 * No database imports here, so the browser can use it.
 */

/** Value of `source` on rows a person entered. Fetches never overwrite these rows. */
export const MANUAL_SOURCE = "manual";
export const isManualSource = (source: string | null | undefined) => source === MANUAL_SOURCE;

export type FieldKind = "int" | "float" | "percent";
export type FieldDef = { key: string; label: string; kind: FieldKind; hint?: string };

const MAX_INT = 2_000_000_000;
const MAX_FLOAT = 1_000_000_000;

export const SOCIAL_FIELDS: FieldDef[] = [
  { key: "followers", label: "Followers (end of day)", kind: "int" },
  { key: "newFollowers", label: "New followers", kind: "int" },
  { key: "impressions", label: "Impressions", kind: "int" },
  { key: "reach", label: "Reach", kind: "int" },
  { key: "engagement", label: "Engagement", kind: "int", hint: "likes + comments + shares (+ clicks / saves where the platform counts them)" },
  { key: "likes", label: "Likes", kind: "int" },
  { key: "comments", label: "Comments", kind: "int" },
  { key: "shares", label: "Shares", kind: "int" },
  { key: "clicks", label: "Clicks", kind: "int" },
  { key: "saves", label: "Saves", kind: "int" },
  { key: "profileVisits", label: "Profile visits", kind: "int" },
  { key: "videoViews", label: "Video views", kind: "int" },
  { key: "watchTimeMin", label: "Watch time (minutes)", kind: "float" },
  { key: "avgViewDurSec", label: "Avg view duration (seconds)", kind: "float" },
  { key: "returningViewers", label: "Returning viewers", kind: "int" },
  { key: "postCount", label: "Posts published", kind: "int" },
];

export const WEBSITE_FIELDS: FieldDef[] = [
  { key: "users", label: "Users", kind: "int" },
  { key: "sessions", label: "Sessions", kind: "int" },
  { key: "newUsers", label: "New users", kind: "int" },
  { key: "bounceRate", label: "Bounce rate (%)", kind: "percent", hint: "0 to 100" },
  { key: "avgSessionDurationSec", label: "Avg session duration (seconds)", kind: "float" },
  { key: "conversions", label: "Key events", kind: "int" },
];

export const BREAKDOWN_FIELDS: FieldDef[] = [
  { key: "users", label: "Users", kind: "int" },
  { key: "sessions", label: "Sessions", kind: "int" },
  { key: "bounceRate", label: "Bounce rate (%)", kind: "percent", hint: "0 to 100" },
];

export const POST_METRIC_FIELDS: FieldDef[] = [
  { key: "likes", label: "Likes", kind: "int" },
  { key: "comments", label: "Comments", kind: "int" },
  { key: "shares", label: "Shares", kind: "int" },
  { key: "saves", label: "Saves", kind: "int" },
  { key: "impressions", label: "Impressions", kind: "int" },
  { key: "reach", label: "Reach", kind: "int" },
  { key: "clicks", label: "Clicks", kind: "int" },
  { key: "views", label: "Views", kind: "int" },
];

export const POST_TYPES = ["post", "reel", "story", "video", "short"] as const;
export const BREAKDOWN_KINDS = ["SOURCE", "LANDING_PAGE"] as const;
export type BreakdownKind = (typeof BREAKDOWN_KINDS)[number];

/**
 * Turn what a person typed into a number. Blank means "not provided" (undefined). Accepts "1,200" style thousands
 * separators; rejects anything else that is not a plain non-negative number within range.
 */
export function parseNumber(raw: unknown, def: FieldDef): { value?: number; error?: string } {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === "string") {
    let t = raw.trim().replace(/\s+/g, "");
    if (t === "") return {};
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
    if (!/^\d+(\.\d+)?$/.test(t)) return { error: `${def.label}: enter a plain number` };
    raw = Number(t);
  }
  if (typeof raw !== "number" || !Number.isFinite(raw)) return { error: `${def.label}: enter a number` };
  if (raw < 0) return { error: `${def.label}: cannot be negative` };
  if (def.kind === "int") {
    if (!Number.isInteger(raw)) return { error: `${def.label}: use a whole number` };
    if (raw > MAX_INT) return { error: `${def.label}: too large` };
  } else if (def.kind === "percent") {
    if (raw > 100) return { error: `${def.label}: must be between 0 and 100` };
  } else if (raw > MAX_FLOAT) {
    return { error: `${def.label}: too large` };
  }
  return { value: raw };
}

/** Parse a bag of raw values against a field list. Unknown keys are ignored; blanks are left out. */
export function parseValues(fields: FieldDef[], input: Record<string, unknown>): { values: Record<string, number>; errors: string[] } {
  const values: Record<string, number> = {};
  const errors: string[] = [];
  for (const f of fields) {
    const r = parseNumber(input[f.key], f);
    if (r.error) errors.push(r.error);
    else if (r.value !== undefined) values[f.key] = r.value;
  }
  return { values, errors };
}

/** Strict `YYYY-MM-DD` as a UTC day. Not in the future, not before 2000. */
export function parseDay(raw: unknown, now = new Date()): { date?: Date; error?: string } {
  if (typeof raw !== "string") return { error: "Choose a date" };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return { error: "Use the date format YYYY-MM-DD" };
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return { error: "That date does not exist" };
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (d.getTime() > today) return { error: "The date cannot be in the future" };
  if (d.getUTCFullYear() < 2000) return { error: "The date is too far back" };
  return { date: d };
}

export const dayString = (d: Date) => d.toISOString().slice(0, 10);
