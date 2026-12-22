import { parseCsv } from "@/lib/manual/csv";

/** Reads the CSV that Google Analytics 4 produces from "Reports snapshot" → Share → Download file → CSV. */

export class AnalyticsError extends Error {}

export const MAX_ANALYTICS_BYTES = 5_000_000;
const MAX_ROWS = 5000;
const MAX_DAYS = 800;

import type { StatKind } from "@/lib/analytics/labels";
export { STAT_KINDS, STAT_LABEL, type StatKind } from "@/lib/analytics/labels";

export type ParsedAnalytics = {
  property: string | null;
  periodStart: Date;
  periodEnd: Date;
  days: { date: Date; users: number | null; newUsers: number | null; sessions?: number | null; bounceRate?: number | null; avgSessionDurationSec?: number | null; conversions?: number | null }[];
  stats: Partial<Record<StatKind, { key: string; value: number }[]>>;
  warnings: string[];
};

type Section = { start: string | null; end: string | null; lines: string[] };

const utcDay = (yyyymmdd: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(yyyymmdd);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
};

function splitSections(text: string) {
  const sections: Section[] = [];
  let start: string | null = null;
  let end: string | null = null;
  let property: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    if (lines.length) sections.push({ start, end, lines });
    lines = [];
  };
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) {
      flush();
      let m: RegExpExecArray | null;
      if ((m = /^#\s*Start date:\s*(\d{8})/.exec(line))) start = m[1];
      else if ((m = /^#\s*End date:\s*(\d{8})/.exec(line))) end = m[1];
      else if ((m = /^#\s*Property:\s*(.+)$/.exec(line))) property = m[1].trim().slice(0, 120);
    } else if (line === "") flush();
    else lines.push(raw);
  }
  flush();
  return { sections, property };
}

const num = (s: string | undefined) => {
  const v = (s ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return Number(v);
};

/** Columns a daily GA4 Explore / report export can carry, by header name. */
const DAILY_COLUMNS: Record<string, "users" | "newUsers" | "sessions" | "bounceRate" | "avgSessionDurationSec" | "conversions"> = {
  "active users": "users", "total users": "users", "users": "users",
  "new users": "newUsers",
  "sessions": "sessions",
  "bounce rate": "bounceRate",
  "average session duration": "avgSessionDurationSec",
  "key events": "conversions", "conversions": "conversions",
};

/** `20260101`, `2026-01-01` or `1/1/2026` as a UTC day. */
function parseDateCell(raw: string): Date | null {
  const t = raw.trim();
  let m: RegExpExecArray | null;
  if (/^\d{8}$/.test(t)) return utcDay(t);
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return utcDay(`${m[1]}${m[2]}${m[3]}`);
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) return utcDay(`${m[3]}${m[1].padStart(2, "0")}${m[2].padStart(2, "0")}`);
  return null;
}

/** Bounce rate as a 0-100 percent: GA4 exports 0.5688 or "56.88%". */
function parsePercent(raw: string | undefined): number | null {
  const t = (raw ?? "").trim().replace(/%$/, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  const pct = (raw ?? "").trim().endsWith("%") || v > 1 ? v : v * 100;
  return pct >= 0 && pct <= 100 ? Math.round(pct * 100) / 100 : null;
}

export function parseAnalyticsCsv(text: string): ParsedAnalytics {
  if (text.length > MAX_ANALYTICS_BYTES) throw new AnalyticsError("That file is too large (5 MB maximum).");
  const { sections, property } = splitSections(text);
  const warnings: string[] = [];
  const stats: ParsedAnalytics["stats"] = {};
  const users = new Map<number, number>();
  const newUsers = new Map<number, number>();
  let dailyPeriod: { start: Date; end: Date } | null = null;
  let anyPeriod: { start: Date; end: Date } | null = null;
  const ignored = new Set<string>();
  type DayOut = ParsedAnalytics["days"][number];
  const explore = new Map<number, DayOut>();

  for (const s of sections) {
    const start = s.start ? utcDay(s.start) : null;
    const end = s.end ? utcDay(s.end) : null;
    const parsed = parseCsv(s.lines.join("\n"));
    if (parsed.error) throw new AnalyticsError(parsed.error);
    const [header, ...rows] = parsed.rows;
    if (!header) continue;
    if (rows.length > MAX_ROWS) throw new AnalyticsError("A table in this file has too many rows.");
    const h0 = header[0]?.trim() ?? "";
    const h1 = header[1]?.trim() ?? "";

    /** Read column `valueCol` of this section as a table of key → number. Sums repeated keys, or keeps the first (averages). */
    const readTable = (kind: StatKind, valueCol: number, mode: "sum" | "first" = "sum") => {
      if (!start || !end) throw new AnalyticsError(`The "${h0}" table has no start and end date.`);
      anyPeriod ??= { start, end };
      const acc = new Map<string, number>();
      for (const r of rows) {
        const key = (r[0] ?? "").trim().slice(0, 300);
        const v = num(r[valueCol]);
        if (!key || v === null || v < 0) continue;
        acc.set(key, mode === "sum" ? (acc.get(key) ?? 0) + v : (acc.get(key) ?? v));
      }
      if (acc.size) stats[kind] = [...acc].map(([key, value]) => ({ key, value }));
    };
    const sumTable = (kind: StatKind) => readTable(kind, 1);
    /** Extra columns that the fuller "Pages and screens" / "Events" reports add next to the first one. */
    const extra = (kind: StatKind, name: string, mode: "sum" | "first" = "sum") => {
      const c = header.findIndex((x) => x.trim().toLowerCase() === name.toLowerCase());
      if (c > 1) readTable(kind, c, mode);
    };

    const metricCols = header.map((x, i) => [i, DAILY_COLUMNS[x.trim().toLowerCase()]] as const).filter(([i, k]) => i > 0 && k);
    const isSnapshotTable = h0 === "Nth day" && header.length === 2 && (h1 === "Active users" || h1 === "New users");
    if ((h0 === "Date" || h0 === "Nth day") && metricCols.length && !isSnapshotTable) {
      for (const r of rows) {
        let date: Date | null = null;
        if (h0 === "Date") date = parseDateCell(r[0] ?? "");
        else {
          const idx = num(r[0]);
          if (start && idx !== null && Number.isInteger(idx) && idx >= 0 && idx <= MAX_DAYS) date = new Date(start.getTime() + idx * 86_400_000);
        }
        if (!date) throw new AnalyticsError(`Unexpected date "${r[0]}" in the daily table.`);
        const day = explore.get(date.getTime()) ?? { date, users: null, newUsers: null };
        for (const [i, k] of metricCols) {
          if (k === "bounceRate") day.bounceRate = parsePercent(r[i]) ?? day.bounceRate ?? null;
          else {
            const v = num(r[i]);
            if (v === null || v < 0) continue;
            if (k === "avgSessionDurationSec") day.avgSessionDurationSec = v;
            else day[k] = Math.round(v);
          }
        }
        explore.set(date.getTime(), day);
      }
      const first = [...explore.keys()].sort((a, b) => a - b);
      if (first.length) anyPeriod ??= { start: new Date(first[0]), end: new Date(first[first.length - 1]) };
    } else if (h0 === "Bounce rate" && !h1) {
      const v = num(rows[0]?.[0]);
      if (v === null || v < 0 || v > 1) throw new AnalyticsError("The bounce rate in this file is not a number between 0 and 1.");
      if (start && end) {
        anyPeriod ??= { start, end };
        stats.BOUNCE_RATE = [{ key: "overall", value: Math.round(v * 10000) / 100 }];
      }
    } else if (h0 === "Nth day" && (h1 === "Active users" || h1 === "New users")) {
      if (!start || !end) throw new AnalyticsError(`The "${h1}" table has no start and end date.`);
      dailyPeriod ??= { start, end };
      if (dailyPeriod.start.getTime() !== start.getTime()) throw new AnalyticsError("The daily tables in this file cover different dates.");
      const target = h1 === "Active users" ? users : newUsers;
      for (const r of rows) {
        const idx = num(r[0]);
        const v = num(r[1]);
        if (idx === null || !Number.isInteger(idx) || idx < 0 || idx > MAX_DAYS) throw new AnalyticsError(`Unexpected day number "${r[0]}" in the ${h1} table.`);
        if (v === null || v < 0 || !Number.isInteger(v)) throw new AnalyticsError(`Unexpected value "${r[1]}" for day ${r[0]} in the ${h1} table.`);
        if (target.has(idx)) throw new AnalyticsError(`Day ${r[0]} appears twice in the ${h1} table.`);
        target.set(idx, v);
      }
    } else if (h0.startsWith("Session primary channel group") && h1 === "Sessions") {
      sumTable("SESSIONS_BY_CHANNEL");
      extra("ENGAGED_SESSIONS_BY_CHANNEL", "Engaged sessions");
      extra("KEY_EVENTS_BY_CHANNEL", "Key events");
      extra("SESSION_ENGAGEMENT_SEC_BY_CHANNEL", "Average online session engagement", "first");
    }
    else if (h0.startsWith("First user primary channel group") && h1 === "New users") sumTable("NEW_USERS_BY_CHANNEL");
    else if (h0 === "Country ID" && h1 === "Active users") sumTable("USERS_BY_COUNTRY");
    else if (h0 === "Page title and screen class" && h1 === "Views") {
      sumTable("VIEWS_BY_PAGE");
      extra("PAGE_USERS", "Active users");
      extra("PAGE_KEY_EVENTS", "Key events");
      extra("PAGE_ENGAGEMENT_SEC", "Average online active user engagement time", "first");
    }
    else if (h0 === "Event name" && h1 === "Event count") {
      sumTable("EVENT_COUNT");
      extra("EVENT_USERS", "Total users");
    }
    else if (h0 === "Event name" && h1 === "Key events") sumTable("KEY_EVENTS");
    else if (h0) ignored.add(h1 && h0 !== "Date" ? `${h0} → ${h1}` : h0);
  }

  const days: ParsedAnalytics["days"] = [];
  if (dailyPeriod) {
    const { start, end } = dailyPeriod;
    const span = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    const idxs = [...new Set([...users.keys(), ...newUsers.keys()])].sort((a, b) => a - b);
    if (idxs.length && idxs[idxs.length - 1] >= span) throw new AnalyticsError("The daily tables run past the end date in the file's header.");
    for (const i of idxs) days.push({ date: new Date(start.getTime() + i * 86_400_000), users: users.get(i) ?? null, newUsers: newUsers.get(i) ?? null });
    if (idxs.length < span) warnings.push(`Only ${idxs.length} of the ${span} days in this period have daily values.`);
  }

  if (explore.size) {
    const have = new Map(days.map((d) => [d.date.getTime(), d]));
    for (const [t, e] of explore) {
      const cur = have.get(t);
      if (cur) Object.assign(cur, Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null && v !== undefined)));
      else days.push(e);
    }
    days.sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  const period = dailyPeriod ?? anyPeriod;
  if (!period || (!days.length && !Object.keys(stats).length)) {
    throw new AnalyticsError('This does not look like a Google Analytics "Reports snapshot" CSV. In GA4 open Reports → Reports snapshot, then Share → Download file → Download CSV.');
  }
  if (!days.length) warnings.push("This file has no daily numbers, so only the period tables are stored.");
  if (ignored.size) warnings.push(`Not stored (GA4 does not give these per day or they are not tracked here): ${[...ignored].slice(0, 6).join("; ")}${ignored.size > 6 ? "…" : ""}.`);
  if (!days.some((d) => d.bounceRate != null || d.sessions != null)) warnings.push("This export has no sessions, bounce rate or key events per day, so those cannot be compared by date range. Add a GA4 Explore export (Date × Sessions, Bounce rate, Average session duration, Key events) for that.");

  return { property, periodStart: period.start, periodEnd: period.end, days, stats, warnings };
}
