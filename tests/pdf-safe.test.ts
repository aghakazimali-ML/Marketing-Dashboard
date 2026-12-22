import { describe, expect, it } from "vitest";
import { pdfSafe } from "@/lib/reports/pdf";

describe("pdfSafe", () => {
  it("keeps Latin text, drops other scripts and replaces text with nothing readable left", () => {
    expect(pdfSafe("Network monitoring – café")).toBe("Network monitoring – café");
    expect(pdfSafe("NETS \u0645\u0631\u062D\u0628\u0627 launch")).toBe("NETS launch");
    expect(pdfSafe("\u0645\u0631\u062D\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645")).toBe("(text in another language)");
    expect(pdfSafe(null)).toBe("");
  });
});
