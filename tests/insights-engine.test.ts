import { describe, expect, it } from "vitest";
import { buildInsights, changePct, growthFor, type DayRow } from "@/lib/insights/engine";

function days(n: number, start: string, f: (i: number) => Partial<DayRow>): DayRow[] {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
    followers: null, newFollowers: null, impressions: null, engagement: null, ...f(i),
  }));
}

describe("insights engine", () => {
  it("changePct handles missing and zero baselines", () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(null, 10)).toBeNull();
  });

  it("compares the last 30 days with the 30 before and follower growth over the range", () => {
    const g = growthFor({ id: "a", name: "A", platform: "FACEBOOK", days: days(60, "2026-01-01", (i) => ({ followers: 1000 + i * 10, impressions: i < 30 ? 100 : 150, newFollowers: 1 })) });
    expect(g.impressions30).toBe(4500);
    expect(g.impressionsChangePct).toBe(50);
    expect(g.followersStart).toBe(1000);
    expect(g.followersNow).toBe(1590);
    expect(g.followerGrowthPct).toBeCloseTo(59);
  });

  it("does not compare when there is no prior window", () => {
    const g = growthFor({ id: "a", name: "A", platform: "FACEBOOK", days: days(20, "2026-01-01", () => ({ impressions: 10 })) });
    expect(g.impressionsChangePct).toBeNull();
  });

  it("flags a sharp fall as high priority and names the fastest-growing channel", () => {
    const report = buildInsights(
      [
        { id: "a", name: "Page A", platform: "FACEBOOK", days: days(60, "2026-01-01", (i) => ({ followers: 1000 + i * 5, impressions: i < 30 ? 1000 : 500 })) },
        { id: "b", name: "Page B", platform: "INSTAGRAM", days: days(60, "2026-01-01", (i) => ({ followers: 500 + i * 20, impressions: 100 })) },
      ],
      [{ title: "Hello", platform: "FACEBOOK", channelName: "Page A", views: 900, impressions: null, engagement: 5, publishedAt: "2026-01-10" }],
      null, "Test period", "2026-01-01"
    );
    expect(report.insights.some((i) => i.priority === "high" && /Facebook reach fell 50%/.test(i.title))).toBe(true);
    expect(report.insights.some((i) => /Page B grew fastest/.test(i.title))).toBe(true);
    expect(report.insights.some((i) => /Top post/.test(i.title))).toBe(true);
    expect(report.summary).toMatch(/Page B grew fastest/);
  });
});
