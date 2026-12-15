import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { MAX_CSV_BYTES } from "@/lib/manual/csv";
import { bad, guard, respond } from "@/lib/manual/http";
import { IMPORT_KINDS, runImport } from "@/lib/manual/import";

const schema = z.object({
  kind: z.enum(IMPORT_KINDS as [string, ...string[]]),
  csv: z.string().max(MAX_CSV_BYTES + 1000),
  dryRun: z.boolean().default(true),
  createMissingChannels: z.boolean().default(false),
});

/**
 * POST {kind, csv, dryRun, createMissingChannels}. Every row is checked first; nothing is saved unless all rows are valid,
 * and with dryRun the answer only says what would happen.
 */
export async function POST(req: NextRequest) {
  const g = await guard(req, 20);
  if (!g.ok) return g.response;
  return respond(async () => {
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return bad("Paste or choose a CSV file first.");
    const result = await runImport(body.data.kind as (typeof IMPORT_KINDS)[number], body.data.csv, { dryRun: body.data.dryRun, createMissingChannels: body.data.createMissingChannels });
    if (result.written !== undefined) {
      await audit("data.imported", { req, actor: g.session, target: body.data.kind, meta: { rows: result.written, channelsCreated: result.channelsToCreate.length } });
    }
    return NextResponse.json(result);
  });
}
