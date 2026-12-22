import type { jsPDF } from "jspdf";

/** What the PDF needs: the /api/reports JSON (dates arrive as strings). */
export type PdfReport = {
  meta: { title: string; period: string; generatedAt: string };
  kpi: Record<string, number | null>;
  platforms: {
    channelId: string; platform: string; name: string;
    followers: number | null; newFollowers: number | null; impressions: number | null; reach: number | null; engagement: number | null;
    likes: number | null; comments: number | null; shares: number | null; clicks: number | null; saves: number | null;
    profileVisits: number | null; videoViews: number | null; watchTimeMin: number | null; postCount: number | null;
    engagementRate: number | null; growthPct: number | null;
  }[];
  series: Record<string, { label: string; impressions: number | null; engagement: number | null; followers: number | null }[]>;
  grain: string;
  postsByPlatform: Record<string, { title: string | null; channelName: string; publishedAt: string; engagement: number | null; likes: number | null; comments: number | null; shares: number | null; views: number | null; impressions: number | null }[]>;
  lifetimeFollowers: Record<string, number>;
  insights?: {
    summary: string;
    growth: { id: string; name: string; platform: string; followersNow: number | null; followerGrowthPct: number | null; impressions30: number | null; impressionsChangePct: number | null; engagement30: number | null; engagementChangePct: number | null; newFollowers30: number | null }[];
    insights: { title: string; observation: string; recommendation: string; priority: "high" | "medium" | "low" }[];
  };
  searchConsole?: { totals: { clicks: number; impressions: number; ctr: number | null; position: number | null }; days: { date: string; clicks: number; impressions: number }[] } | null;
  website: {
    connected: boolean; users: number | null; sessions: number | null; newUsers: number | null; bounceRate: number | null;
    avgSessionDurationSec: number | null; conversions: number | null;
    trafficSources: { source: string; users: number | null; sessions: number | null }[];
    topLandingPages: { page: string; sessions: number | null; bounceRate: number | null }[];
    pagesAreViews?: boolean;
  };
};

type Rgb = [number, number, number];

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const hasArabic = (t: string) => ARABIC.test(t);
// Set once an Arabic font is in the document; until then Arabic text is treated like any other unsupported script.
let shapeArabic: ((t: string) => string) | null = null;

/**
 * The PDF's built-in font only draws Latin characters. Arabic is drawn with an embedded font (shaped and reversed for
 * right-to-left); other scripts (Chinese and so on) are dropped. When nothing readable is left, say the text is in
 * another language.
 */
export function pdfSafe(text: string | null | undefined, fallback = "(text in another language)"): string {
  if (!text) return "";
  const arabicOk = shapeArabic !== null;
  const allowed = arabicOk
    ? /[^\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u0600-\u06FF\u0750-\u077F]/g
    : /[^\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g;
  const kept = text.replace(allowed, " ").replace(/\s+/g, " ").trim();
  const hadOther = kept.length < text.replace(/\s+/g, " ").trim().length;
  if (arabicOk && hasArabic(kept)) {
    // Shape each Arabic run on its own so Latin words around it keep their order.
    return kept.replace(/[\u0600-\u06FF\u0750-\u077F]+(?:[ \u060C]+[\u0600-\u06FF\u0750-\u077F]+)*/g, (run) => shapeArabic!(run));
  }
  if (!hadOther) return kept;
  return /[A-Za-z0-9]{3}/.test(kept) ? kept : fallback;
}

/** Use the embedded font for text that was shaped as Arabic, the normal font otherwise. */
function fontFor(doc: jsPDF, text: string, style: "normal" | "bold" = "normal") {
  if (shapeArabic && hasArabic(text)) doc.setFont("Amiri", "normal");
  else doc.setFont("helvetica", style);
}

async function loadArabicFont(doc: jsPDF) {
  try {
    const res = await fetch("/fonts/Amiri-Regular.ttf");
    if (!res.ok) throw new Error("font");
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    doc.addFileToVFS("Amiri-Regular.ttf", btoa(bin));
    doc.addFont("Amiri-Regular.ttf", "Amiri", "normal");
    const d = doc as unknown as { processArabic?: (t: string) => string };
    shapeArabic = typeof d.processArabic === "function" ? (t) => d.processArabic!(t) : null;
  } catch {
    shapeArabic = null;
  }
}

const INK: Rgb = [20, 40, 32];
const MUTED: Rgb = [105, 120, 112];
const LINE: Rgb = [222, 228, 224];
const BG: Rgb = [244, 247, 245];
const GREEN: Rgb = [16, 96, 64];
const PLATFORM: Record<string, { label: string; color: Rgb }> = {
  LINKEDIN: { label: "LinkedIn", color: [10, 102, 194] },
  FACEBOOK: { label: "Facebook", color: [24, 119, 242] },
  INSTAGRAM: { label: "Instagram", color: [225, 48, 108] },
  YOUTUBE: { label: "YouTube", color: [220, 30, 30] },
};
const W = 297, H = 210, M = 10;

/** 1,234 → 1.2K, 1,234,567 → 1.2M. */
export const compact = (v: number | null | undefined, digits = 1): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(digits).replace(/\.0+$/, "")}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(digits).replace(/\.0+$/, "")}K`;
  return Math.round(v).toLocaleString("en-US");
};
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${v.toFixed(1)}%`);
const dur = (s: number | null) => (s === null ? "–" : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
const sum = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((a, b) => a + (b ?? 0), 0) : null);

function setFill(doc: jsPDF, c: Rgb) { doc.setFillColor(c[0], c[1], c[2]); }
function setText(doc: jsPDF, c: Rgb) { doc.setTextColor(c[0], c[1], c[2]); }
function setDraw(doc: jsPDF, c: Rgb) { doc.setDrawColor(c[0], c[1], c[2]); }

function page(doc: jsPDF, first: boolean, brand: string, title: string, period: string, logo: string | null, accent: Rgb) {
  if (!first) doc.addPage();
  setFill(doc, BG); doc.rect(0, 0, W, H, "F");
  setFill(doc, [255, 255, 255]); doc.rect(0, 0, W, 22, "F");
  setDraw(doc, LINE); doc.setLineWidth(0.3); doc.line(0, 22, W, 22);
  setFill(doc, accent); doc.rect(0, 0, 3, 22, "F");
  let x = M + 2;
  if (logo) { try { setFill(doc, [7, 43, 28]); doc.roundedRect(x, 3, 20, 15, 2, 2, "F"); doc.addImage(logo, "PNG", x + 0.8, 3.8, 18.4, 13.7); x += 24; } catch { /* a logo that cannot be drawn is skipped */ } }
  setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.text(brand, x, 9);
  setText(doc, INK); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(title, x, 17);
  setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(period, W - M, 13, { align: "right" });
}

function card(doc: jsPDF, x: number, y: number, w: number, h: number, title?: string, subtitle?: string) {
  setFill(doc, [255, 255, 255]); setDraw(doc, LINE); doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2, 2, "FD");
  if (title) { setText(doc, INK); doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text(title, x + 4, y + 7); }
  if (subtitle) { setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(subtitle, x + 4, y + 11.5); }
}

function tile(doc: jsPDF, x: number, y: number, w: number, label: string, value: string, accent: Rgb, note?: string) {
  card(doc, x, y, w, 21);
  setFill(doc, accent); doc.rect(x + 0.2, y + 4, 1.2, 13, "F");
  setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.text(label, x + 5, y + 7.5);
  setText(doc, INK); doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.text(value, x + 5, y + 16);
  if (note) { setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); doc.text(note, x + w - 3, y + 17.5, { align: "right" }); }
}

function tiles(doc: jsPDF, y: number, items: { label: string; value: string; note?: string }[], accent: Rgb, perRow = 4) {
  const gap = 3;
  const w = (W - 2 * M - gap * (perRow - 1)) / perRow;
  items.forEach((t, i) => tile(doc, M + (i % perRow) * (w + gap), y + Math.floor(i / perRow) * 24, w, t.label, t.value, accent, t.note));
  return y + Math.ceil(items.length / perRow) * 24;
}

type Line = { name: string; color: Rgb; values: (number | null)[]; secondary?: boolean };

/** Line chart inside a card: light gridlines, a few axis labels, one polyline per series. */
function lineChart(doc: jsPDF, x: number, y: number, w: number, h: number, labels: string[], lines: Line[]) {
  const px = x + 14, py = y + 4, pw = w - 28, ph = h - 16;
  const all = lines.flatMap((l) => l.values).filter((v): v is number => v !== null);
  if (labels.length < 2 || !all.length) {
    setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text("No data in this period", x + w / 2, y + h / 2, { align: "center" });
    return;
  }
  const primary = lines.filter((l) => !l.secondary).flatMap((l) => l.values).filter((v): v is number => v !== null);
  const second = lines.filter((l) => l.secondary).flatMap((l) => l.values).filter((v): v is number => v !== null);
  const scale = (vals: number[]) => { const mx = Math.max(...vals, 1); const st = niceStep(mx / 3); return { st, top: Math.ceil(mx / st) * st }; };
  const A = scale(primary.length ? primary : all);
  const B = second.length ? scale(second) : null;
  doc.setFontSize(7); doc.setFont("helvetica", "normal");
  for (let i = 0; i * A.st <= A.top + 1e-9; i++) {
    const v = i * A.st;
    const gy = py + ph - (v / A.top) * ph;
    setDraw(doc, LINE); doc.setLineWidth(0.2); doc.line(px, gy, px + pw, gy);
    setText(doc, MUTED); doc.text(compact(v, 1), px - 2, gy + 1.2, { align: "right" });
    if (B) { const lc = lines.find((l) => l.secondary)!.color; setText(doc, lc); doc.text(compact((v / A.top) * B.top, 1), px + pw + 2, gy + 1.2); }
  }
  const n = labels.length;
  const xAt = (i: number) => px + (i / (n - 1)) * pw;
  const ticks = Math.min(5, n);
  for (let t = 0; t < ticks; t++) {
    const i = Math.round((t / (ticks - 1)) * (n - 1));
    setText(doc, MUTED); doc.text(shortDate(labels[i]), xAt(i), py + ph + 5, { align: t === 0 ? "left" : t === ticks - 1 ? "right" : "center" });
  }
  for (const l of lines) {
    const top = l.secondary && B ? B.top : A.top;
    setDraw(doc, l.color); doc.setLineWidth(0.5);
    let prev: [number, number] | null = null;
    l.values.forEach((v, i) => {
      if (v === null) { prev = null; return; }
      const pt: [number, number] = [xAt(i), py + ph - (Math.max(v, 0) / top) * ph];
      if (prev) doc.line(prev[0], prev[1], pt[0], pt[1]);
      prev = pt;
    });
  }
  // legend
  let lx = px;
  for (const l of lines) {
    setFill(doc, l.color); doc.circle(lx + 1, py + ph + 10.2, 1, "F");
    setText(doc, MUTED); doc.text(l.name, lx + 3.5, py + ph + 11); lx += 8 + doc.getTextWidth(l.name);
  }
}

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

function shortDate(label: string) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(label);
  if (!m) return label;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return m[3] ? `${month} ${Number(m[3])}, ${m[1]}` : `${month} ${m[1]}`;
}

/** Horizontal bars with the label on the left and the value on the right, like GA's "New users by channel". */
function barList(doc: jsPDF, x: number, y: number, w: number, h: number, items: { label: string; value: number | null }[], color: Rgb) {
  const rows = items.filter((i) => i.value !== null && (i.value as number) > 0).slice(0, 8);
  if (!rows.length) {
    setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text("No data in this period", x + w / 2, y + h / 2, { align: "center" });
    return;
  }
  const max = Math.max(...rows.map((r) => r.value as number));
  const rh = Math.min(9, h / rows.length);
  const labelW = Math.min(46, w * 0.38), valW = 14;
  rows.forEach((r, i) => {
    const ry = y + i * rh;
    setText(doc, INK); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    fontFor(doc, r.label); doc.text(doc.splitTextToSize(r.label, labelW - 2)[0], x, ry + rh * 0.62);
    const bw = Math.max(0.6, ((w - labelW - valW) * (r.value as number)) / max);
    setFill(doc, color); doc.roundedRect(x + labelW, ry + rh * 0.2, bw, rh * 0.5, 0.6, 0.6, "F");
    setText(doc, MUTED); doc.text(compact(r.value), x + w, ry + rh * 0.62, { align: "right" });
  });
}

type AutoTable = (doc: jsPDF, opts: Record<string, unknown>) => void;

function table(doc: jsPDF, autoTable: AutoTable, x: number, y: number, w: number, head: string[], body: string[][], accent: Rgb, align: ("left" | "right")[], maxHeight = Infinity) {
  const rowH = 5.4;
  const fit = Math.max(1, Math.floor((maxHeight - rowH - 1) / rowH));
  const shown = body.slice(0, fit);
  autoTable(doc, {
    startY: y,
    margin: { left: x, right: W - x - w },
    tableWidth: w,
    head: [head.map((h, i) => ({ content: h, styles: { halign: align[i] } }))],
    body: shown,
    theme: "plain",
    styles: { fontSize: 7.5, cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 }, overflow: "ellipsize", valign: "middle" },
    headStyles: { textColor: MUTED, fontStyle: "bold", fontSize: 7, lineColor: accent, lineWidth: { bottom: 0.4 } },
    columnStyles: Object.fromEntries(align.map((a, i) => [i, { halign: a }])),
    didParseCell: (d: { section: string; cell: { text: string[]; styles: { font?: string } } }) => {
      if (d.section === "body" && shapeArabic && hasArabic(d.cell.text.join(""))) d.cell.styles.font = "Amiri";
    },
  });
  if (body.length > shown.length) {
    setText(doc, MUTED); doc.setFont("helvetica", "italic"); doc.setFontSize(7);
    doc.text(`+ ${body.length - shown.length} more not shown`, x + w - 1.5, y + rowH * (shown.length + 1) + 4, { align: "right" });
  }
}

const metricTiles = (rows: PdfReport["platforms"], lifetime: Record<string, number>, platform: string) => {
  const get = (k: keyof PdfReport["platforms"][number]) => sum(rows.map((r) => r[k] as number | null));
  const followers = sum(rows.map((r) => lifetime[r.channelId] ?? null));
  const imp = get("impressions"), eng = get("engagement");
  const erParts = rows.filter((r) => r.engagementRate !== null);
  const er = erParts.length ? erParts.reduce((a, r) => a + (r.engagementRate ?? 0), 0) / erParts.length : null;
  const label = platform === "INSTAGRAM" || platform === "YOUTUBE" || platform === "FACEBOOK" ? "Views / impressions" : "Impressions";
  const all: { label: string; value: number | string | null; kind?: "pct" | "time" }[] = [
    { label: "Followers (lifetime)", value: followers },
    { label: "New followers", value: get("newFollowers") },
    { label: label, value: imp },
    { label: "Reach", value: get("reach") },
    { label: "Engagement", value: eng },
    { label: "Engagement rate", value: er, kind: "pct" },
    { label: "Clicks", value: get("clicks") },
    { label: "Likes", value: get("likes") },
    { label: "Comments", value: get("comments") },
    { label: "Shares", value: get("shares") },
    { label: "Saves", value: get("saves") },
    { label: "Profile visits", value: get("profileVisits") },
    { label: "Video views", value: get("videoViews") },
    { label: "Watch time (hours)", value: (() => { const m = get("watchTimeMin"); return m === null ? null : m / 60; })() },
    { label: "Posts published", value: get("postCount") },
  ];
  return all
    .filter((t) => t.value !== null && t.value !== undefined)
    .slice(0, 8)
    .map((t) => ({ label: t.label, value: t.kind === "pct" ? pct(t.value as number) : compact(t.value as number) }));
};

export async function buildSnapshotPdf(report: PdfReport, brand: string, logo: string | null): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default as unknown as AutoTable;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  shapeArabic = null;
  if (hasArabic(JSON.stringify([report.postsByPlatform, report.platforms.map((r) => r.name), report.website, report.insights]))) await loadArabicFont(doc);
  const period = report.meta.period;
  const generated = new Date(report.meta.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  let pageNo = 0;
  const footer = () => {
    pageNo++;
    setText(doc, MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(7);
    doc.text(`${brand} · Generated ${generated}`, M, H - 4);
    doc.text(`Page ${pageNo}`, W - M, H - 4, { align: "right" });
  };

  // ---- Overview ----
  page(doc, true, brand, "Social media performance", period, logo, GREEN);
  const rows = report.platforms;
  const lifetime = report.lifetimeFollowers;
  const k = report.kpi;
  const totalFollowers = sum(rows.map((r) => lifetime[r.channelId] ?? null));
  const y = tiles(doc, 27, [
    { label: "Total followers (lifetime)", value: compact(totalFollowers) },
    { label: "New followers", value: compact(k.newFollowers) },
    { label: "Impressions", value: compact(k.impressions) },
    { label: "Engagement", value: compact(k.engagement) },
  ], GREEN);
  const leftW = 175;
  card(doc, M, y + 1, leftW, 62, "Impressions and engagement over time", report.grain === "week" ? "Weekly totals, all platforms" : "Daily totals, all platforms");
  const all = report.series.ALL ?? [];
  lineChart(doc, M, y + 12, leftW, 50, all.map((p) => p.label), [
    { name: "Impressions", color: GREEN, values: all.map((p) => p.impressions) },
    { name: "Engagement (right axis)", color: [232, 140, 20], values: all.map((p) => p.engagement), secondary: true },
  ]);
  const rx = M + leftW + 3, rw = W - M - rx;
  card(doc, rx, y + 1, rw, 62, "Followers by platform", "Lifetime");
  const byPlatform = Object.keys(PLATFORM).map((p) => ({ p, rows: rows.filter((r) => r.platform === p) })).filter((x) => x.rows.length);
  barList(doc, rx + 4, y + 17, rw - 8, 42, byPlatform.map((x) => ({ label: PLATFORM[x.p].label, value: sum(x.rows.map((r) => lifetime[r.channelId] ?? null)) })), GREEN);
  const ty = y + 67;
  card(doc, M, ty, W - 2 * M, H - ty - 9, "Pages", "Every page on its own for this period");
  table(doc, autoTable, M + 3, ty + 14, W - 2 * M - 6, ["Platform", "Page", "Followers", "New", "Impressions", "Engagement", "Eng. rate", "Clicks"],
    rows.map((r) => [PLATFORM[r.platform]?.label ?? r.platform, pdfSafe(r.name), compact(lifetime[r.channelId] ?? null), compact(r.newFollowers), compact(r.impressions), compact(r.engagement), pct(r.engagementRate), compact(r.clicks)]),
    GREEN, ["left", "left", "right", "right", "right", "right", "right", "right"], H - ty - 9 - 15);
  footer();

  // ---- AI insights ----
  const ai = report.insights;
  if (ai && (ai.summary || ai.insights.length)) {
    const ACC: Rgb = [112, 72, 200];
    const PRI: Record<string, { label: string; color: Rgb }> = { high: { label: "High priority", color: [200, 50, 50] }, medium: { label: "Medium", color: [210, 130, 20] }, low: { label: "Low", color: [90, 110, 100] } };
    const aiPage = () => page(doc, false, brand, "AI insights", period, logo, ACC);
    aiPage();
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    const sumLines: string[] = doc.splitTextToSize(pdfSafe(ai.summary), W - 2 * M - 10).slice(0, 5);
    const sumH = 14 + sumLines.length * 4.4;
    card(doc, M, 27, W - 2 * M, sumH, "Summary");
    setText(doc, INK); fontFor(doc, sumLines.join(" ")); doc.setFontSize(9); doc.text(sumLines, M + 4, 27 + 13);
    let cy = 27 + sumH + 3;
    const growth = ai.growth.filter((g) => g.followersNow !== null).slice(0, 7);
    if (growth.length) {
      const gh = 12 + (growth.length + 1) * 5.4 + 3;
      card(doc, M, cy, W - 2 * M, gh, "Growth ratios", "Last 30 days against the 30 days before");
      const sg = (v: number | null) => (v === null ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(Math.abs(v) >= 100 ? 0 : 1)}%`);
      table(doc, autoTable, M + 3, cy + 13, W - 2 * M - 6, ["Page", "Followers", "Follower growth", "Impressions (30d)", "Change", "Engagement (30d)", "Change"],
        growth.map((g) => [`${PLATFORM[g.platform]?.label ?? g.platform} · ${pdfSafe(g.name).replace(/^NETS International\s*/i, "")}`, compact(g.followersNow), sg(g.followerGrowthPct), compact(g.impressions30), sg(g.impressionsChangePct), compact(g.engagement30), sg(g.engagementChangePct)]),
        ACC, ["left", "right", "right", "right", "right", "right", "right"]);
      cy += gh + 3;
    }
    // recommendation cards, two columns
    const colW = (W - 2 * M - 3) / 2;
    const measure = (it: { observation: string; recommendation: string }) => {
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
      const o: string[] = doc.splitTextToSize(pdfSafe(it.observation), colW - 8);
      const r: string[] = doc.splitTextToSize(`Recommendation: ${pdfSafe(it.recommendation)}`, colW - 8);
      return { o, r, h: 15 + (o.length + r.length) * 3.5 + 3 };
    };
    let rowY = cy;
    for (let i = 0; i < ai.insights.length; i += 2) {
      const pair = ai.insights.slice(i, i + 2).map((it) => ({ it, m: measure(it) }));
      const h = Math.max(...pair.map((q) => q.m.h));
      if (rowY + h > H - 10) { footer(); aiPage(); rowY = 27; }
      pair.forEach(({ it, m }, c) => {
        const x = M + c * (colW + 3);
        card(doc, x, rowY, colW, h);
        const pr = PRI[it.priority] ?? PRI.low;
        setFill(doc, pr.color); doc.roundedRect(x + 4, rowY + 3.2, 2.4, 2.4, 1.2, 1.2, "F");
        setText(doc, pr.color); doc.setFont("helvetica", "bold"); doc.setFontSize(6.5); doc.text(pr.label.toUpperCase(), x + 8, rowY + 5.2);
        setText(doc, INK); fontFor(doc, pdfSafe(it.title), "bold"); doc.setFontSize(9); doc.text(doc.splitTextToSize(pdfSafe(it.title), colW - 8)[0], x + 4, rowY + 10.5);
        fontFor(doc, m.o.join(" ")); doc.setFontSize(7.5); setText(doc, MUTED); doc.text(m.o, x + 4, rowY + 15);
        setText(doc, INK); fontFor(doc, m.r.join(" ")); doc.text(m.r, x + 4, rowY + 15 + m.o.length * 3.5 + 1);
      });
      rowY += h + 3;
    }
    footer();
  }

  // ---- Search Console ----
  const sc = report.searchConsole;
  if (sc) {
    const ACC: Rgb = [30, 110, 200];
    page(doc, false, brand, "Search Console", period, logo, ACC);
    const yy = tiles(doc, 27, [
      { label: "Clicks", value: compact(sc.totals.clicks) }, { label: "Impressions", value: compact(sc.totals.impressions) },
      { label: "Average CTR", value: pct(sc.totals.ctr) }, { label: "Average position", value: sc.totals.position === null ? "–" : sc.totals.position.toFixed(1) },
    ], ACC);
    const ch = H - yy - 13;
    card(doc, M, yy + 1, W - 2 * M, ch, "Clicks and impressions over time", "Daily");
    lineChart(doc, M, yy + 12, W - 2 * M, ch - 11, sc.days.map((d) => d.date), [
      { name: "Impressions", color: ACC, values: sc.days.map((d) => d.impressions) },
      { name: "Clicks (right axis)", color: [232, 140, 20], values: sc.days.map((d) => d.clicks), secondary: true },
    ]);
    footer();
  }

  // ---- One page per platform ----
  for (const { p, rows: pr } of byPlatform) {
    const meta = PLATFORM[p];
    page(doc, false, brand, `${meta.label} analytics`, period, logo, meta.color);
    const ty0 = tiles(doc, 27, metricTiles(pr, lifetime, p), meta.color);
    const cy = ty0 + 1;
    const ch = 62;
    const series = report.series[p] ?? [];
    card(doc, M, cy, leftW, ch, "Impressions and engagement over time", report.grain === "week" ? "Weekly totals" : "Daily totals");
    lineChart(doc, M, cy + 11, leftW, ch - 11, series.map((s) => s.label), [
      { name: p === "YOUTUBE" ? "Thumbnail impressions" : "Impressions", color: meta.color, values: series.map((s) => s.impressions) },
      { name: "Engagement (right axis)", color: [232, 140, 20], values: series.map((s) => s.engagement), secondary: true },
    ]);
    card(doc, rx, cy, rw, ch, pr.length > 1 ? "Impressions by page" : "Engagement breakdown", pr.length > 1 ? undefined : "Likes, comments, shares, saves");
    barList(
      doc, rx + 4, cy + 14, rw - 8, ch - 18,
      pr.length > 1
        ? pr.map((r) => ({ label: pdfSafe(r.name).replace(/^NETS International\s*/i, "") || pdfSafe(r.name), value: r.impressions }))
        : [
            { label: "Likes", value: pr[0].likes }, { label: "Comments", value: pr[0].comments }, { label: "Shares", value: pr[0].shares },
            { label: "Saves", value: pr[0].saves }, { label: "Clicks", value: pr[0].clicks },
          ],
      meta.color,
    );
    const py = cy + ch + 3;
    card(doc, M, py, W - 2 * M, H - py - 9, "Top posts", "Highest engagement in this period");
    const posts = report.postsByPlatform[p] ?? [];
    if (posts.length) {
      table(doc, autoTable, M + 3, py + 14, W - 2 * M - 6, ["Post", "Page", "Published", "Engagement", "Likes", "Comments", "Shares"],
        posts.map((x) => [pdfSafe(x.title ?? "Untitled").slice(0, 90), pdfSafe(x.channelName).replace(/^NETS International\s*/i, ""), new Date(x.publishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), compact(x.engagement), compact(x.likes), compact(x.comments), compact(x.shares)]),
        meta.color, ["left", "left", "left", "right", "right", "right", "right"], H - py - 9 - 15);
    } else {
      setText(doc, MUTED); doc.setFontSize(9); doc.text("No posts with engagement numbers in this period.", M + 5, py + 22);
    }
    footer();
  }

  // ---- Website ----
  const w = report.website;
  if (w.connected) {
    page(doc, false, brand, "Website analytics", period, logo, [26, 143, 92]);
    const yy = tiles(doc, 27, [
      { label: "Users", value: compact(w.users) }, { label: "Sessions", value: compact(w.sessions) }, { label: "New users", value: compact(w.newUsers) },
      { label: "Bounce rate", value: pct(w.bounceRate) }, { label: "Avg session duration", value: dur(w.avgSessionDurationSec) }, { label: "Key events", value: compact(w.conversions) },
    ], [26, 143, 92], 3);
    const cy = yy + 1, hh = H - cy - 9;
    const half = (W - 2 * M - 3) / 2;
    card(doc, M, cy, half, hh, "Traffic sources", "Sessions by channel");
    barList(doc, M + 4, cy + 16, half - 8, hh - 20, w.trafficSources.map((t) => ({ label: pdfSafe(t.source), value: t.sessions })), [26, 143, 92]);
    card(doc, M + half + 3, cy, half, hh, w.pagesAreViews ? "Top pages" : "Top landing pages", w.pagesAreViews ? "By views" : "By sessions");
    table(doc, autoTable, M + half + 6, cy + 14, half - 6, ["Page", w.pagesAreViews ? "Views" : "Sessions", "Bounce"],
      w.topLandingPages.slice(0, 9).map((r) => [pdfSafe(r.page).slice(0, 70), compact(r.sessions), pct(r.bounceRate)]), [26, 143, 92], ["left", "right", "right"], hh - 18);
    footer();
  }
  return doc;
}
