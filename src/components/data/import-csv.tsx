"use client";

import { useState } from "react";
import { apiRequest } from "@/lib/client/api";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { IMPORT_KINDS, templateExample, templateHeader, type ImportKind } from "@/lib/manual/import-spec";
import type { ImportResult } from "@/lib/manual/import";
import { toCsv } from "@/lib/manual/csv";
import { ghostBtn, inputClass, labelClass, Notice, primaryBtn } from "./common";

const KIND_LABEL: Record<ImportKind, string> = { social: "Social daily metrics", website: "Website daily metrics", breakdown: "Traffic sources & landing pages", posts: "Posts" };

export function ImportCsv() {
  const [kind, setKind] = useState<ImportKind>("social");
  const [text, setText] = useState("");
  const [create, setCreate] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  function downloadTemplate() {
    const blob = new Blob([toCsv([templateHeader(kind), templateExample(kind)])], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${kind}-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function run(dryRun: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await apiRequest<ImportResult>("/api/manual/import", { method: "POST", body: JSON.stringify({ kind, csv: text, dryRun, createMissingChannels: create }) });
      setResult(r);
      setChecked(dryRun && r.ok);
      if (!dryRun && r.ok) {
        toast.push({ kind: "success", title: "Imported", body: `${r.written ?? r.rows} rows saved.` });
        setText("");
        setChecked(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setResult(null);
    setChecked(false);
    setError(null);
    setNote(null);
    if (/\.(csv|txt)$/i.test(f.name) || f.type.startsWith("text/")) {
      setText(await f.text());
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", f);
      const res = await fetch("/api/manual/convert", { method: "POST", body: form, credentials: "same-origin" });
      const body = (await res.json().catch(() => ({}))) as { csv?: string; rows?: number; note?: string; error?: string };
      if (!res.ok || !body.csv) throw new Error(body.error ?? "That file could not be read.");
      setText(body.csv);
      setNote(`${body.note ?? ""} ${body.rows ?? 0} data rows found. Review them below, then press Check file.`.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title="Import from CSV" subtitle="Paste or upload a spreadsheet export. Every row is checked first, and nothing is saved unless all rows are valid.">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="imp-kind" className={labelClass}>What are you importing?</label>
          <select id="imp-kind" value={kind} onChange={(e) => { setKind(e.target.value as ImportKind); setResult(null); setChecked(false); }} className={inputClass}>
            {IMPORT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </div>
        <div className="flex items-end"><button type="button" className={ghostBtn} onClick={downloadTemplate}>Download template</button></div>
      </div>
      <p className="mt-2 text-xs text-muted">Columns: {templateHeader(kind).join(", ")}</p>

      <div className="mt-4">
        <label htmlFor="imp-file" className={labelClass}>Upload a file (.csv, .xlsx or text-based .pdf)</label>
        <input id="imp-file" type="file" accept=".csv,.txt,.xlsx,.pdf,text/csv,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
      </div>
      <div className="mt-3">
        <label htmlFor="imp-text" className={labelClass}>…or paste CSV text</label>
        <textarea id="imp-text" value={text} onChange={(e) => { setText(e.target.value); setResult(null); setChecked(false); }} rows={8} spellCheck={false} className={`${inputClass} font-mono text-xs`} />
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={create} onChange={(e) => { setCreate(e.target.checked); setResult(null); setChecked(false); }} />
        Create channels that don’t exist yet
      </label>

      {note ? <div className="mt-3"><Notice>{note}</Notice></div> : null}
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      {result ? (
        <div className="mt-4 space-y-2">
          {result.ok ? (
            <Notice tone="ok">{result.written != null ? `Imported ${result.written} rows.` : `${result.rows} rows look good.`}{result.channelsToCreate.length ? ` Will create: ${result.channelsToCreate.map((c) => `${c.platform} · ${c.name}`).join(", ")}.` : ""}</Notice>
          ) : (
            <Notice tone="error">{result.errorCount} problem{result.errorCount === 1 ? "" : "s"} found. Nothing was saved.</Notice>
          )}
          {result.errors.length > 0 ? (
            <ul className="max-h-56 overflow-auto rounded-2xl border border-line bg-surface p-3 text-xs text-muted">
              {result.errors.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={ghostBtn} disabled={busy || !text.trim()} onClick={() => run(true)}>{busy ? "Checking…" : "Check file"}</button>
        <button type="button" className={primaryBtn} disabled={busy || !checked} onClick={() => run(false)}>Import</button>
      </div>
    </SectionCard>
  );
}
