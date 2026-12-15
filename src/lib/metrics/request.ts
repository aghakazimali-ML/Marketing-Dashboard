import { parseRangeParams } from "@/lib/metrics/params";
import type { DateRange } from "@/lib/metrics/periods";

export type RequestRange = { range: DateRange };

/** Parse the date-range query (preset or custom from/to). */
export async function resolveRequestRange(sp: { preset?: string; from?: string; to?: string }): Promise<RequestRange> {
  return { range: parseRangeParams(sp) };
}
