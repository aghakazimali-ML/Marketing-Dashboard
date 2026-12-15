import {
  BREAKDOWN_FIELDS, POST_METRIC_FIELDS, SOCIAL_FIELDS, WEBSITE_FIELDS, type FieldDef,
} from "@/lib/manual/fields";

export type ImportKind = "social" | "website" | "breakdown" | "posts";
export const IMPORT_KINDS: ImportKind[] = ["social", "website", "breakdown", "posts"];

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Header words accepted for each column, normalised (lower case, letters and digits only). */
function metricAliases(fields: FieldDef[]): Record<string, string[]> {
  return Object.fromEntries(fields.map((f) => [f.key, [norm(f.key), norm(f.label), norm(f.label.split("(")[0])]]));
}

export type Spec = { required: string[]; columns: Record<string, string[]>; fields: FieldDef[] };
export const SPECS: Record<ImportKind, Spec> = {
  social: { required: ["platform", "channel", "date"], fields: SOCIAL_FIELDS, columns: { platform: ["platform", "network"], channel: ["channel", "page", "account", "profile"], date: ["date", "day"], ...metricAliases(SOCIAL_FIELDS) } },
  website: { required: ["channel", "date"], fields: WEBSITE_FIELDS, columns: { channel: ["channel", "website", "site", "property"], date: ["date", "day"], ...metricAliases(WEBSITE_FIELDS) } },
  breakdown: { required: ["channel", "date", "type", "name"], fields: BREAKDOWN_FIELDS, columns: { channel: ["channel", "website", "site", "property"], date: ["date", "day"], type: ["type", "kind"], name: ["name", "source", "page", "landingpage", "pagepath", "key"], ...metricAliases(BREAKDOWN_FIELDS) } },
  posts: { required: ["platform", "channel", "date", "title"], fields: POST_METRIC_FIELDS, columns: { platform: ["platform", "network"], channel: ["channel", "page", "account", "profile"], date: ["date", "day", "published", "publishedat"], title: ["title", "post", "caption"], url: ["url", "link", "permalink"], posttype: ["posttype", "type", "format"], ...metricAliases(POST_METRIC_FIELDS) } },
};

/** Column headers a template for this kind should have (the first alias of each column). */
export function templateHeader(kind: ImportKind): string[] {
  const spec = SPECS[kind];
  const named: Record<string, string> = { platform: "platform", channel: "channel", date: "date", type: "type", name: "name", title: "title", url: "url", posttype: "post_type" };
  const base = Object.keys(spec.columns).filter((k) => named[k]);
  return [...base.map((k) => named[k]), ...spec.fields.map((f) => f.key)];
}

export function templateExample(kind: ImportKind): string[] {
  const header = templateHeader(kind);
  const sample: Record<string, string> = {
    platform: kind === "posts" || kind === "social" ? "LINKEDIN" : "", channel: kind === "social" || kind === "posts" ? "Company page" : "Main website",
    date: "2026-12-01", type: "SOURCE", name: "Organic Search", title: "Product launch", url: "https://example.com/post", post_type: "post",
  };
  return header.map((h) => sample[h] ?? (spec(kind).fields.some((f) => f.key === h) ? "100" : ""));
}
const spec = (k: ImportKind) => SPECS[k];
