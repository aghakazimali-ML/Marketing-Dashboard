/** Small, dependency-free CSV reader for the manual import (quotes, escaped quotes, CRLF, BOM, `,` `;` or tab). */

export const MAX_CSV_BYTES = 1_000_000;
export const MAX_CSV_ROWS = 5000;

function detectDelimiter(firstLine: string): string {
  let best = ",";
  let bestCount = -1;
  for (const d of [",", ";", "\t"]) {
    let count = 0;
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === d) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

export function parseCsv(input: string, maxRows = MAX_CSV_ROWS): { rows: string[][]; error?: string } {
  if (input.length > MAX_CSV_BYTES) return { rows: [], error: `The file is too large (limit ${Math.round(MAX_CSV_BYTES / 1000)} KB).` };
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text.split(/\r?\n/, 1)[0] ?? "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) rows.push(row); // skip blank lines
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n") endRow();
    else if (ch === "\r") {
      if (text[i + 1] !== "\n") endRow();
    } else cell += ch;
    i++;
  }
  if (quoted) return { rows: [], error: "A quoted value is missing its closing quote." };
  if (cell !== "" || row.length) endRow();
  if (rows.length > maxRows + 1) return { rows: [], error: `Too many rows (limit ${maxRows}).` };
  return { rows };
}

/** Quote a value for CSV output (templates). */
export function csvField(v: string | number): string {
  const s = String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
