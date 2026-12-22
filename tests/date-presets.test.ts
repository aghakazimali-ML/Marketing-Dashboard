import { describe, expect, it } from "vitest";
import { DATA_START, isDatePreset, resolveDateRange } from "@/lib/metrics/periods";

describe("All Data preset", () => {
  it("runs from the first day with data to today", () => {
    const now = new Date(2026, 11, 22, 10);
    const r = resolveDateRange("all", undefined, undefined, now);
    expect(r.label).toBe("All Data");
    expect(r.start.getTime()).toBe(DATA_START.getTime());
    expect(r.end.getFullYear()).toBe(2026);
    expect(r.end.getDate()).toBe(22);
    expect(isDatePreset("all")).toBe(true);
  });
});
