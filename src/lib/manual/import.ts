import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Platform } from "@/generated/prisma/client";
import { parseCsv } from "@/lib/manual/csv";
import { BREAKDOWN_KINDS, parseDay, parseValues, type BreakdownKind } from "@/lib/manual/fields";
import { MANUAL_POST_PREFIX, ManualError, cleanKey, cleanUrl, writeBreakdown, writeManualPost, writeSocialDay, writeWebsiteDay } from "@/lib/manual/service";

import { SPECS, norm, IMPORT_KINDS, templateHeader, templateExample, type ImportKind } from "@/lib/manual/import-spec";
export { SPECS, IMPORT_KINDS, templateHeader, templateExample };
export type { ImportKind };

export type ImportResult = {
  ok: boolean;
  rows: number;
  errors: { line: number; message: string }[];
  errorCount: number;
  channelsToCreate: { platform: string; name: string }[];
  written?: number;
};

const SOCIAL_PLATFORMS = ["LINKEDIN", "FACEBOOK", "INSTAGRAM", "YOUTUBE"] as const;
const MAX_REPORTED_ERRORS = 50;

type Resolved = { id: string; platform: Platform; name: string };

export async function runImport(kind: ImportKind, text: string, opts: { dryRun: boolean; createMissingChannels: boolean }): Promise<ImportResult> {
  const fail = (message: string): ImportResult => ({ ok: false, rows: 0, errors: [{ line: 1, message }], errorCount: 1, channelsToCreate: [] });
  const parsed = parseCsv(text);
  if (parsed.error) return fail(parsed.error);
  if (parsed.rows.length < 2) return fail("The file needs a header row and at least one data row.");

  const sp = SPECS[kind];
  const header = parsed.rows[0].map(norm);
  const col: Record<string, number> = {};
  for (const [key, aliases] of Object.entries(sp.columns)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) col[key] = idx;
  }
  const missing = sp.required.filter((r) => col[r] === undefined);
  if (missing.length) return fail(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template to see the expected columns.`);
  const metricCols = sp.fields.filter((f) => col[f.key] !== undefined);
  if (kind !== "posts" && !metricCols.length) return fail("None of the number columns were found. Download the template to see the expected columns.");

  const channels = await prisma.channel.findMany({ select: { id: true, platform: true, name: true } });
  const byKey = new Map<string, Resolved>(channels.map((c) => [`${c.platform}|${c.name.toLowerCase()}`, c]));
  const toCreate = new Map<string, { platform: Platform; name: string }>();

  type Row =
    | { kind: "social" | "website"; key: string; date: Date; values: Record<string, number> }
    | { kind: "breakdown"; key: string; date: Date; type: BreakdownKind; name: string; values: Record<string, number> }
    | { kind: "posts"; key: string; date: Date; title: string; url: string | null; postType: string | null; values: Record<string, number> };
  const rows: Row[] = [];
  const errors: { line: number; message: string }[] = [];
  let errorCount = 0;
  const bad = (line: number, message: string) => {
    errorCount++;
    if (errors.length < MAX_REPORTED_ERRORS) errors.push({ line, message });
  };

  for (let r = 1; r < parsed.rows.length; r++) {
    const line = r + 1;
    const cells = parsed.rows[r];
    const get = (k: string) => (col[k] === undefined ? "" : (cells[col[k]] ?? "").trim());

    let platform: Platform;
    if (kind === "social" || kind === "posts") {
      const p = get("platform").toUpperCase().replace(/\s+/g, "");
      if (!(SOCIAL_PLATFORMS as readonly string[]).includes(p)) { bad(line, `Platform "${get("platform")}" is not one of ${SOCIAL_PLATFORMS.join(", ")}.`); continue; }
      platform = p as Platform;
    } else platform = "WEBSITE";

    const name = get("channel");
    if (!name) { bad(line, "The channel name is empty."); continue; }
    if (name.length > 120) { bad(line, "The channel name is too long."); continue; }
    const day = parseDay(get("date"));
    if (day.error || !day.date) { bad(line, `Date "${get("date")}": ${day.error}`); continue; }
    const { values, errors: numErrors } = parseValues(sp.fields, Object.fromEntries(metricCols.map((f) => [f.key, get(f.key)])));
    if (numErrors.length) { bad(line, numErrors[0]); continue; }

    const key = `${platform}|${name.toLowerCase()}`;
    if (!byKey.has(key)) {
      if (!opts.createMissingChannels) { bad(line, `${platform === "WEBSITE" ? "Website" : platform} channel "${name}" was not found. Add it under Pages & Fetch, or tick "Create channels that do not exist yet".`); continue; }
      toCreate.set(key, { platform, name });
    }

    if (kind === "social" || kind === "website") {
      if (!Object.keys(values).length) { bad(line, "This row has no numbers."); continue; }
      rows.push({ kind, key, date: day.date, values });
    } else if (kind === "breakdown") {
      const t = get("type").toUpperCase().replace(/[\s-]+/g, "_");
      const type = t === "PAGE" || t === "LANDING" ? "LANDING_PAGE" : t;
      if (!(BREAKDOWN_KINDS as readonly string[]).includes(type)) { bad(line, `Type "${get("type")}" must be SOURCE or LANDING_PAGE.`); continue; }
      let nameKey: string;
      try { nameKey = cleanKey(get("name")); } catch (e) { bad(line, e instanceof ManualError ? e.message : "Invalid name."); continue; }
      if (!Object.keys(values).length) { bad(line, "This row has no numbers."); continue; }
      rows.push({ kind: "breakdown", key, date: day.date, type: type as BreakdownKind, name: nameKey, values });
    } else {
      const title = get("title");
      if (!title) { bad(line, "The post title is empty."); continue; }
      if (title.length > 300) { bad(line, "The post title is too long."); continue; }
      let url: string | null;
      try { url = cleanUrl(get("url")); } catch (e) { bad(line, e instanceof ManualError ? e.message : "Invalid link."); continue; }
      const postType = get("posttype").toLowerCase() || null;
      rows.push({ kind: "posts", key, date: day.date, title, url, postType, values });
    }
  }

  const result: ImportResult = {
    ok: errorCount === 0,
    rows: rows.length,
    errors,
    errorCount,
    channelsToCreate: [...toCreate.values()].map((c) => ({ platform: c.platform, name: c.name })),
  };
  if (!result.ok || opts.dryRun) return result;

  await prisma.$transaction(
    async (tx) => {
      for (const [key, c] of toCreate) {
        const created = await tx.channel.create({ data: { platform: c.platform, name: c.name, isActive: true }, select: { id: true, platform: true, name: true } });
        byKey.set(key, created);
      }
      for (const row of rows) {
        const ch = byKey.get(row.key) as Resolved;
        if (row.kind === "posts") {
          // Same channel + day + title updates the same post, so importing a file twice never duplicates it.
          const hash = createHash("sha1").update(`${ch.id}|${row.date.toISOString().slice(0, 10)}|${row.title}`).digest("hex").slice(0, 20);
          await writeManualPost(tx, ch, {
            externalId: `${MANUAL_POST_PREFIX}csv-${hash}`, channelId: ch.id, title: row.title, permalink: row.url,
            publishedAt: new Date(row.date.getTime() + 12 * 3_600_000), postType: row.postType, metrics: row.values,
          });
        } else if (row.kind === "breakdown") await writeBreakdown(tx, ch.id, row.date, row.type, row.name, row.values);
        else if (row.kind === "social") await writeSocialDay(tx, ch.id, row.date, row.values);
        else await writeWebsiteDay(tx, ch.id, row.date, row.values);
      }
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
  return { ...result, written: rows.length };
}
