import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Platform, Prisma } from "@/generated/prisma/client";
import { MANUAL_SOURCE, POST_TYPES, SOCIAL_FIELDS, WEBSITE_FIELDS, splitPeriod, type BreakdownKind } from "@/lib/manual/fields";

/** Either the shared client or an open transaction. */
export type Db = Prisma.TransactionClient;

/** A problem the person can fix; becomes a 400 response. */
export class ManualError extends Error {}

export const MANUAL_POST_PREFIX = "manual:";
const todayUtc = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

type ChannelKind = "social" | "website";

export async function requireChannel(db: Db, channelId: string, kind: ChannelKind) {
  const ch = await db.channel.findUnique({ where: { id: channelId }, select: { id: true, platform: true, name: true } });
  if (!ch) throw new ManualError("That channel no longer exists.");
  if (kind === "website" && ch.platform !== "WEBSITE") throw new ManualError("Choose a website (Google Analytics) channel.");
  if (kind === "social" && ch.platform === "WEBSITE") throw new ManualError("Choose a social channel (LinkedIn, Facebook, Instagram or YouTube).");
  return ch;
}

function requireNumbers(values: Record<string, number>) {
  if (!Object.keys(values).length) throw new ManualError("Enter at least one number.");
}

// Raw writes: the caller has already validated the channel and the numbers (the import does this once for all rows).
export const writeSocialDay = (db: Db, channelId: string, date: Date, values: Record<string, number>) =>
  db.channelDailyMetric.upsert({
    where: { channelId_date: { channelId, date } },
    create: { channelId, date, source: MANUAL_SOURCE, ...values },
    update: { source: MANUAL_SOURCE, fetchedAt: new Date(), ...values },
  });

export const writeWebsiteDay = (db: Db, channelId: string, date: Date, values: Record<string, number>) =>
  db.websiteDailyMetric.upsert({
    where: { propertyChannelId_date: { propertyChannelId: channelId, date } },
    create: { propertyChannelId: channelId, date, source: MANUAL_SOURCE, ...values },
    update: { source: MANUAL_SOURCE, fetchedAt: new Date(), ...values },
  });

export const writeBreakdown = (db: Db, channelId: string, date: Date, kind: BreakdownKind, key: string, values: Record<string, number>) =>
  db.websiteBreakdown.upsert({
    where: { channelId_date_kind_key: { channelId, date, kind, key } },
    create: { channelId, date, kind, key, source: MANUAL_SOURCE, ...values },
    update: { source: MANUAL_SOURCE, fetchedAt: new Date(), ...values },
  });

/** Save a day of social metrics. Fields left out keep their stored value; the row becomes "manual" (protected from fetches). */
export async function saveSocialDay(db: Db, channelId: string, date: Date, values: Record<string, number>) {
  await requireChannel(db, channelId, "social");
  requireNumbers(values);
  return writeSocialDay(db, channelId, date, values);
}

export async function saveWebsiteDay(db: Db, channelId: string, date: Date, values: Record<string, number>) {
  await requireChannel(db, channelId, "website");
  requireNumbers(values);
  return writeWebsiteDay(db, channelId, date, values);
}

/**
 * Save totals for a week or month by spreading them over its days. Days that already hold numbers for these fields are
 * left alone unless `overwrite` is set, so nothing stored is lost by accident.
 */
export async function savePeriod(db: Db, kind: ChannelKind, channelId: string, days: Date[], values: Record<string, number>, overwrite: boolean) {
  await requireChannel(db, channelId, kind);
  requireNumbers(values);
  const fields = kind === "social" ? SOCIAL_FIELDS : WEBSITE_FIELDS;
  const parts = splitPeriod(fields, values, days.length);
  const keys = Object.keys(values);
  const existing = (kind === "social"
    ? await db.channelDailyMetric.findMany({ where: { channelId, date: { in: days } } })
    : await db.websiteDailyMetric.findMany({ where: { propertyChannelId: channelId, date: { in: days } } })) as unknown as Record<string, unknown>[];
  const clashing = existing.filter((row) => {
    const i = days.findIndex((d) => d.getTime() === (row.date as Date).getTime());
    return Object.keys(parts[i] ?? {}).some((k) => row[k] !== null && row[k] !== undefined);
  });
  if (clashing.length && !overwrite) {
    throw new ManualError(`${clashing.length} of these ${days.length} days already have numbers. Tick “Replace days that already have numbers” to overwrite them, or enter a different period.`);
  }
  for (let i = 0; i < days.length; i++) {
    if (!Object.keys(parts[i]).length) continue;
    await (kind === "social" ? writeSocialDay(db, channelId, days[i], parts[i]) : writeWebsiteDay(db, channelId, days[i], parts[i]));
  }
  return { days: days.length, replaced: clashing.length, fields: keys };
}

export function cleanKey(raw: unknown): string {
  const key = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!key) throw new ManualError("Enter a traffic source or page.");
  if (key.length > 512) throw new ManualError("That name is too long.");
  return key;
}

export async function saveBreakdown(db: Db, channelId: string, date: Date, kind: BreakdownKind, key: string, values: Record<string, number>) {
  await requireChannel(db, channelId, "website");
  requireNumbers(values);
  return writeBreakdown(db, channelId, date, kind, key, values);
}

/** Only http(s) links: the value is rendered as a link, so `javascript:` and friends must never get in. */
export function cleanUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) return null;
  if (typeof raw !== "string" || raw.length > 2000) throw new ManualError("The link is not valid.");
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("scheme");
    return u.toString();
  } catch {
    throw new ManualError("The link must start with http:// or https://.");
  }
}

export type ManualPostInput = {
  id?: string;
  externalId?: string;
  channelId: string;
  title: string;
  permalink?: string | null;
  publishedAt: Date;
  postType?: string | null;
  metrics: Record<string, number>;
};

/** Create or update a manually entered post (its single metrics row is dated today). */
export async function saveManualPost(db: Db, input: ManualPostInput) {
  const ch = await requireChannel(db, input.channelId, "social");
  return writeManualPost(db, ch, input);
}

export async function writeManualPost(db: Db, ch: { platform: Platform }, input: ManualPostInput) {
  const title = input.title.trim();
  if (!title) throw new ManualError("Give the post a title.");
  if (title.length > 300) throw new ManualError("The title is too long.");
  const postType = input.postType?.trim().toLowerCase() || null;
  if (postType && !(POST_TYPES as readonly string[]).includes(postType)) throw new ManualError("Unknown post type.");
  const fields = { title, permalink: input.permalink ?? null, postType, publishedAt: input.publishedAt };

  let postId: string;
  if (input.id) {
    const existing = await db.post.findUnique({ where: { id: input.id }, select: { id: true, externalId: true } });
    if (!existing || !existing.externalId.startsWith(MANUAL_POST_PREFIX)) throw new ManualError("Only posts you entered by hand can be edited here.");
    postId = (await db.post.update({ where: { id: input.id }, data: { ...fields, channelId: input.channelId, platform: ch.platform as Platform }, select: { id: true } })).id;
  } else {
    const externalId = input.externalId ?? `${MANUAL_POST_PREFIX}${randomUUID()}`;
    postId = (
      await db.post.upsert({
        where: { channelId_externalId: { channelId: input.channelId, externalId } },
        create: { channelId: input.channelId, platform: ch.platform as Platform, externalId, ...fields },
        update: fields,
        select: { id: true },
      })
    ).id;
  }
  await db.postMetrics.deleteMany({ where: { postId } });
  await db.postMetrics.create({ data: { postId, date: todayUtc(), ...input.metrics } });
  return postId;
}

export async function deleteManualPost(db: Db, id: string) {
  const p = await db.post.findUnique({ where: { id }, select: { externalId: true } });
  if (!p || !p.externalId.startsWith(MANUAL_POST_PREFIX)) throw new ManualError("Only posts you entered by hand can be deleted here.");
  await db.post.delete({ where: { id } });
}

/** Delete a stored day. For a fetched day this reverts to "no data" until the next fetch refills it. */
export async function deleteDay(db: Db, kind: ChannelKind, channelId: string, date: Date) {
  if (kind === "social") await db.channelDailyMetric.deleteMany({ where: { channelId, date } });
  else await db.websiteDailyMetric.deleteMany({ where: { propertyChannelId: channelId, date } });
}

export async function deleteBreakdown(db: Db, id: string) {
  await db.websiteBreakdown.deleteMany({ where: { id } });
}

// ---- reads for the forms -------------------------------------------------------------------

const SOCIAL_SELECT = {
  date: true, source: true, followers: true, newFollowers: true, impressions: true, reach: true, engagement: true, likes: true,
  comments: true, shares: true, clicks: true, saves: true, profileVisits: true, videoViews: true, watchTimeMin: true,
  avgViewDurSec: true, returningViewers: true, postCount: true,
} as const;
const WEBSITE_SELECT = { date: true, source: true, users: true, sessions: true, newUsers: true, bounceRate: true, avgSessionDurationSec: true, conversions: true } as const;

export async function getDay(kind: ChannelKind, channelId: string, date: Date) {
  return kind === "social"
    ? prisma.channelDailyMetric.findUnique({ where: { channelId_date: { channelId, date } }, select: SOCIAL_SELECT })
    : prisma.websiteDailyMetric.findUnique({ where: { propertyChannelId_date: { propertyChannelId: channelId, date } }, select: WEBSITE_SELECT });
}

export async function listRecentDays(kind: ChannelKind, channelId: string, limit = 30) {
  return kind === "social"
    ? prisma.channelDailyMetric.findMany({ where: { channelId }, orderBy: { date: "desc" }, take: limit, select: SOCIAL_SELECT })
    : prisma.websiteDailyMetric.findMany({ where: { propertyChannelId: channelId }, orderBy: { date: "desc" }, take: limit, select: WEBSITE_SELECT });
}

export async function listBreakdowns(channelId: string, date: Date) {
  return prisma.websiteBreakdown.findMany({
    where: { channelId, date },
    orderBy: [{ kind: "asc" }, { sessions: "desc" }],
    select: { id: true, kind: true, key: true, users: true, sessions: true, bounceRate: true, source: true },
  });
}

export async function listManualPosts(channelId?: string, limit = 50) {
  const posts = await prisma.post.findMany({
    where: { externalId: { startsWith: MANUAL_POST_PREFIX }, ...(channelId ? { channelId } : {}) },
    orderBy: { publishedAt: "desc" },
    take: limit,
    include: { channel: { select: { name: true, platform: true } }, metrics: { orderBy: { date: "desc" }, take: 1 } },
  });
  return posts.map((p) => {
    const m = p.metrics[0];
    return {
      id: p.id, channelId: p.channelId, channelName: p.channel.name, platform: p.channel.platform, title: p.title ?? "",
      permalink: p.permalink, postType: p.postType, publishedAt: p.publishedAt.toISOString(),
      metrics: { likes: m?.likes ?? null, comments: m?.comments ?? null, shares: m?.shares ?? null, saves: m?.saves ?? null, impressions: m?.impressions ?? null, reach: m?.reach ?? null, clicks: m?.clicks ?? null, views: m?.views ?? null },
    };
  });
}
