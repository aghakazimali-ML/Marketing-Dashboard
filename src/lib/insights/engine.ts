/** Rule-based insights and growth ratios. Pure functions: no database, no AI key. */

export type DayRow = {
  date: string; // YYYY-MM-DD
  followers: number | null;
  newFollowers: number | null;
  impressions: number | null;
  engagement: number | null;
};
export type ChannelInput = { id: string; name: string; platform: string; days: DayRow[] };
export type PostInput = { title: string | null; platform: string; channelName: string; views: number | null; impressions: number | null; engagement: number | null; publishedAt: string };
export type WebsiteInput = { days: { date: string; users: number | null }[]; trafficSources: { source: string; sessions: number | null }[] };

export type GrowthRow = {
  id: string; name: string; platform: string;
  followersNow: number | null; followersStart: number | null; followerGrowthPct: number | null;
  impressions30: number | null; impressionsChangePct: number | null;
  engagement30: number | null; engagementChangePct: number | null;
  newFollowers30: number | null; newFollowersChangePct: number | null;
  lastDay: string | null;
};
export type Insight = { title: string; observation: string; recommendation: string; priority: "high" | "medium" | "low" };
export type InsightReport = { summary: string; growth: GrowthRow[]; insights: Insight[] };

const PLATFORM_LABEL: Record<string, string> = { LINKEDIN: "LinkedIn", FACEBOOK: "Facebook", INSTAGRAM: "Instagram", YOUTUBE: "YouTube", WEBSITE: "Website" };
const label = (p: string) => PLATFORM_LABEL[p] ?? p;
const nf = (n: number) => Math.round(n).toLocaleString("en-US");
const pctStr = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;

const dayMs = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);

function sum(rows: DayRow[], key: "impressions" | "engagement" | "newFollowers"): number | null {
  let total = 0, seen = false;
  for (const r of rows) { const v = r[key]; if (v !== null) { total += v; seen = true; } }
  return seen ? total : null;
}
export function changePct(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev <= 0) return null;
  return ((cur - prev) / prev) * 100;
}

/** Last-30-days vs the 30 days before, anchored on the channel's own newest day. */
export function growthFor(ch: ChannelInput, rangeStart = ""): GrowthRow {
  const days = [...ch.days].sort((a, b) => a.date.localeCompare(b.date));
  const withF = days.filter((d) => d.followers !== null && d.date >= rangeStart);
  const last = days.length ? days[days.length - 1].date : null;
  const followersNow = withF.length ? withF[withF.length - 1].followers : null;
  const followersStart = withF.length ? withF[0].followers : null;
  let cur: DayRow[] = [], prev: DayRow[] = [];
  if (last) {
    const a = t(last);
    cur = days.filter((d) => t(d.date) > a - 30 * dayMs);
    prev = days.filter((d) => t(d.date) <= a - 30 * dayMs && t(d.date) > a - 60 * dayMs);
  }
  const ok = prev.length >= 20; // need a real prior window to compare
  const c = (k: "impressions" | "engagement" | "newFollowers") => [sum(cur, k), ok ? sum(prev, k) : null] as const;
  const [imp, impP] = c("impressions"), [eng, engP] = c("engagement"), [nfw, nfwP] = c("newFollowers");
  return {
    id: ch.id, name: ch.name, platform: ch.platform,
    followersNow, followersStart, followerGrowthPct: withF.length >= 2 ? changePct(followersNow, followersStart) : null,
    impressions30: imp, impressionsChangePct: changePct(imp, impP),
    engagement30: eng, engagementChangePct: changePct(eng, engP),
    newFollowers30: nfw, newFollowersChangePct: changePct(nfw, nfwP),
    lastDay: last,
  };
}

export function buildInsights(channels: ChannelInput[], posts: PostInput[], website: WebsiteInput | null, periodLabel: string, rangeStart = ""): InsightReport {
  const growth = channels.map((c) => growthFor(c, rangeStart));
  const insights: Insight[] = [];

  // Audience size
  const byPlatform = new Map<string, { followers: number; imp: number; impPrev: number; eng: number; impOk: boolean }>();
  for (const g of growth) {
    const cur = byPlatform.get(g.platform) ?? { followers: 0, imp: 0, impPrev: 0, eng: 0, impOk: true };
    cur.followers += g.followersNow ?? 0;
    cur.imp += g.impressions30 ?? 0;
    cur.eng += g.engagement30 ?? 0;
    if (g.impressions30 !== null && g.impressionsChangePct !== null) cur.impPrev += g.impressions30 / (1 + g.impressionsChangePct / 100);
    else if (g.impressions30 !== null) cur.impOk = false;
    byPlatform.set(g.platform, cur);
  }
  const totalFollowers = [...byPlatform.values()].reduce((s, p) => s + p.followers, 0);
  const ranked = [...byPlatform.entries()].filter(([, p]) => p.followers > 0).sort((a, b) => b[1].followers - a[1].followers);
  if (ranked.length > 1 && totalFollowers > 0) {
    const [name, p] = ranked[0];
    insights.push({
      title: `${label(name)} is your biggest audience`,
      observation: `${nf(totalFollowers)} followers across ${ranked.length} platforms. ${label(name)} holds ${nf(p.followers)} (${Math.round((p.followers / totalFollowers) * 100)}%), ${ranked.slice(1).map(([n, x]) => `${label(n)} ${nf(x.followers)}`).join(", ")}.`,
      recommendation: `Keep ${label(name)} as the main channel for announcements and use the smaller channels to test new content before scaling it.`,
      priority: "low",
    });
  }

  // Follower growth over the selected period
  const growing = growth.filter((g) => g.followerGrowthPct !== null && (g.followersStart ?? 0) >= 100).sort((a, b) => (b.followerGrowthPct ?? 0) - (a.followerGrowthPct ?? 0));
  if (growing.length) {
    const best = growing[0], worst = growing[growing.length - 1];
    insights.push({
      title: `${best.name} grew fastest (${pctStr(best.followerGrowthPct!)})`,
      observation: `${best.name} went from ${nf(best.followersStart!)} to ${nf(best.followersNow!)} followers over ${periodLabel}.${worst !== best ? ` The slowest was ${worst.name} at ${pctStr(worst.followerGrowthPct!)}.` : ""} Earlier follower counts are worked back from daily new followers, so they are approximate.`,
      recommendation: `Study what ${best.name} posts and repeat it on ${worst !== best ? worst.name : "the other channels"}.`,
      priority: "medium",
    });
  }

  // Momentum per platform: last 30 days vs the 30 before
  const spikeIn = (platform: string, chs: ChannelInput[]) => {
    // Biggest single day inside the prior 30-day window, and its share of that window.
    const tot = new Map<string, number>();
    let last = "";
    for (const c of chs.filter((x) => x.platform === platform)) for (const d of c.days) if (d.impressions !== null) { tot.set(d.date, (tot.get(d.date) ?? 0) + d.impressions); if (d.date > last) last = d.date; }
    if (!last) return null;
    const a = t(last);
    let top: [string, number] | null = null, all = 0;
    for (const [d, v] of tot) if (t(d) <= a - 30 * dayMs && t(d) > a - 60 * dayMs) { all += v; if (!top || v > top[1]) top = [d, v]; }
    return top && all > 0 && top[1] / all >= 0.3 ? top[0] : null;
  };
  for (const [name, p] of byPlatform) {
    if (!p.impOk || p.impPrev < 500) continue;
    const ch = changePct(p.imp, p.impPrev);
    if (ch === null || Math.abs(ch) < 15) continue;
    const spike = ch < 0 ? spikeIn(name, channels) : null;
    insights.push(ch < 0 ? {
      title: `${label(name)} reach fell ${Math.abs(Math.round(ch))}% in the last 30 days`,
      observation: `${nf(p.imp)} views/impressions in the latest 30 days against ${nf(p.impPrev)} in the 30 days before.${spike ? ` The earlier window was lifted by one very big day (${spike}), so part of this drop is that peak not repeating.` : ""}`,
      recommendation: `Check whether posting slowed down, and bring back the formats that performed best on ${label(name)} earlier in the year.`,
      priority: ch <= -25 && !spike ? "high" : "medium",
    } : {
      title: `${label(name)} reach rose ${Math.round(ch)}% in the last 30 days`,
      observation: `${nf(p.imp)} views/impressions in the latest 30 days against ${nf(p.impPrev)} in the 30 days before.`,
      recommendation: `Keep the current posting pattern on ${label(name)} and repeat the content behind the rise.`,
      priority: "medium",
    });
  }

  // Peak days
  const peaks: { platform: string; date: string; value: number }[] = [];
  const dayTotals = new Map<string, Map<string, number>>();
  for (const ch of channels) {
    const m = dayTotals.get(ch.platform) ?? new Map<string, number>();
    for (const d of ch.days) if (d.impressions !== null) m.set(d.date, (m.get(d.date) ?? 0) + d.impressions);
    dayTotals.set(ch.platform, m);
  }
  for (const [platform, m] of dayTotals) {
    let best: [string, number] | null = null;
    for (const e of m) if (!best || e[1] > best[1]) best = e;
    if (best && best[1] > 0) peaks.push({ platform, date: best[0], value: best[1] });
  }
  peaks.sort((a, b) => b.value - a.value);
  if (peaks.length) {
    const p = peaks[0];
    insights.push({
      title: `Biggest day: ${p.date} on ${label(p.platform)}`,
      observation: `${nf(p.value)} views/impressions in a single day on ${label(p.platform)}.${peaks[1] ? ` Next best: ${label(peaks[1].platform)} on ${peaks[1].date} with ${nf(peaks[1].value)}.` : ""}`,
      recommendation: "Look at what was posted around those days (a campaign, event or video) and plan the next one in the same style.",
      priority: "low",
    });
  }

  // Top post
  const scored = posts.map((x) => ({ x, score: x.views ?? x.impressions ?? 0 })).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  if (scored.length) {
    const { x, score } = scored[0];
    insights.push({
      title: `Top post: ${label(x.platform)}, ${score >= 1000 ? nf(score) : score} views`,
      observation: `"${(x.title ?? "Untitled").slice(0, 90)}" on ${x.channelName}, published ${x.publishedAt.slice(0, 10)}, is the most viewed of ${posts.length} posts.`,
      recommendation: "Reuse its topic and format in your next posts, and cross-post it to the other channels.",
      priority: "medium",
    });
  }

  // Engagement per platform
  const rates = [...byPlatform.entries()].filter(([, p]) => p.imp > 1000 && p.eng > 0).map(([n, p]) => [n, (p.eng / p.imp) * 100] as const).sort((a, b) => b[1] - a[1]);
  if (rates.length > 1) {
    insights.push({
      title: `${label(rates[0][0])} has the best engagement rate`,
      observation: `Last 30 days, engagement per view: ${rates.map(([n, r]) => `${label(n)} ${r.toFixed(1)}%`).join(", ")}.`,
      recommendation: `Copy the post style from ${label(rates[0][0])} where ${label(rates[rates.length - 1][0])} gets the weakest response.`,
      priority: "low",
    });
  }

  // Website
  if (website) {
    const src = website.trafficSources.filter((s) => s.sessions !== null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0));
    const tot = src.reduce((s, x) => s + (x.sessions ?? 0), 0);
    if (src.length && tot > 0) {
      const social = src.filter((s) => /social/i.test(s.source)).reduce((s, x) => s + (x.sessions ?? 0), 0);
      insights.push({
        title: `${src[0].source} brings the most website visits`,
        observation: `${src.slice(0, 3).map((s) => `${s.source} ${nf(s.sessions!)} (${Math.round(((s.sessions ?? 0) / tot) * 100)}%)`).join(", ")} of ${nf(tot)} sessions. Social channels together send ${Math.round((social / tot) * 100)}%.`,
        recommendation: social / tot < 0.1 ? "Social sends few visits. Add links to the website in posts and use the link-click data to see which posts drive traffic." : "Social is a meaningful source. Keep linking posts to the website.",
        priority: social / tot < 0.1 ? "medium" : "low",
      });
    }
    const wd = [...website.days].filter((d) => d.users !== null).sort((a, b) => a.date.localeCompare(b.date));
    if (wd.length >= 60) {
      const a = t(wd[wd.length - 1].date);
      const cur = wd.filter((d) => t(d.date) > a - 30 * dayMs).reduce((s, d) => s + (d.users ?? 0), 0);
      const prv = wd.filter((d) => t(d.date) <= a - 30 * dayMs && t(d.date) > a - 60 * dayMs).reduce((s, d) => s + (d.users ?? 0), 0);
      const ch = changePct(cur, prv);
      if (ch !== null && Math.abs(ch) >= 10) {
        insights.push({
          title: `Website visitors ${ch < 0 ? "fell" : "rose"} ${Math.abs(Math.round(ch))}% in the last 30 days`,
          observation: `${nf(cur)} daily active users summed over the last 30 days, against ${nf(prv)} in the 30 days before.`,
          recommendation: ch < 0 ? "Compare against campaigns and posts in the earlier window to see what drove the higher level." : "Note what changed in this window and keep doing it.",
          priority: ch <= -25 ? "high" : "medium",
        });
      }
    }
  }

  const order = { high: 0, medium: 1, low: 2 } as const;
  insights.sort((a, b) => order[a.priority] - order[b.priority]);
  const top = growing[0];
  const summary = `Across ${ranked.length || byPlatform.size} social platforms you have ${nf(totalFollowers)} followers (${periodLabel}).` +
    (top ? ` ${top.name} grew fastest at ${pctStr(top.followerGrowthPct!)}.` : "") +
    (insights.some((i) => i.priority === "high") ? ` ${insights.filter((i) => i.priority === "high").length} item(s) need attention.` : " Nothing is declining sharply.");
  return { summary, growth, insights: insights.slice(0, 8) };
}
