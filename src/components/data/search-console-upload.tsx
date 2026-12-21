"use client";

import { useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { DIMENSION_LABEL, type Dimension } from "@/lib/searchconsole/dimensions";
import type { ImportSummary } from "@/lib/searchconsole/store";
import { Notice, TextField, ghostBtn, labelClass, primaryBtn, fmtNum, type Channel } from "./common";

const NEW = "__new__";

export function SearchConsoleUpload({ channels, onImported }: { channels: Channel[]; onImported: () => void }) {
  const sites = channels.filter((c) => c.platform === "WEBSITE");
  const [siteId, setSiteId] = useState(sites[0]?.id ?? NEW);
  const [newName, setNewName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function send(f: File, dryRun: boolean) {
    const form = new FormData();
    form.append("file", f);
    form.append("dryRun", String(dryRun));
    if (siteId === NEW) form.append("newName", newName);
    else form.append("channelId", siteId);
    const res = await fetch("/api/manual/search-console", { method: "POST", body: form, credentials: "same-origin" });
    const body = (await res.json().catch(() => ({}))) as ImportSummary & { error?: string };
    if (!res.ok) throw new Error(body.error ?? "That file could not be read.");
    return body;
  }

  async function check(f: File | null = file) {
    if (!f) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      setSummary(await send(f, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  async function doImport() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const done = await send(file, false);
      setSummary(done);
      setFile(null);
      toast.push({ kind: "success", title: "Search Console data imported", body: `${done.days} days, ${done.periodStart} to ${done.periodEnd}.` });
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  const needName = siteId === NEW && !newName.trim();

  return (
    <SectionCard title="Google Search Console export" subtitle="In Search Console open Performance, pick your dates, press Export, Download CSV, and upload the .zip here. Send as long a period as you like.">
      <div className="grid gap-3 sm:grid-cols-2">
        {sites.length > 0 ? (
          <div>
            <label htmlFor="sc-site" className={labelClass}>Website</label>
            <select id="sc-site" value={siteId} onChange={(e) => { setSiteId(e.target.value); setSummary(null); }} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
              {sites.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW}>New website…</option>
            </select>
          </div>
        ) : null}
        {siteId === NEW ? <TextField label="Website name" value={newName} onChange={setNewName} placeholder="example.com" /> : null}
      </div>
      <p className="mt-2 text-xs text-muted">The data is stored under this website, so you can filter any date range on the Search Console page and compare it with earlier periods.</p>

      <div className="mt-4">
        <label htmlFor="sc-file" className={labelClass}>Export file (.zip)</label>
        <input id="sc-file" type="file" accept=".zip,application/zip" disabled={busy || needName} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) void check(f); }} className="text-sm" />
      </div>

      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      {summary ? (
        <div className="mt-4 space-y-2">
          <Notice tone={summary.written ? "ok" : "info"}>
            {summary.written ? "Imported. " : "Looks good. "}
            <strong>{summary.periodStart}</strong> to <strong>{summary.periodEnd}</strong> · {summary.days} days · {fmtNum(summary.totals.clicks)} clicks · {fmtNum(summary.totals.impressions)} impressions · average position {summary.totals.position}
          </Notice>
          <p className="text-xs text-muted">
            Also found: {(Object.entries(summary.reports) as [Dimension, number][]).map(([d, n]) => `${DIMENSION_LABEL[d]} (${fmtNum(n)})`).join(", ") || "no report tables"}.
          </p>
          {!summary.written && (summary.replacesDays > 0 || summary.replacesReports > 0) ? (
            <Notice>{summary.replacesDays} of these days and {summary.replacesReports} report rows for exactly this period are already stored. Importing replaces them with this file.</Notice>
          ) : null}
          {summary.warnings.map((w) => <p key={w} className="text-xs text-muted">Note: {w}</p>)}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !file || !summary || summary.written || needName} onClick={doImport}>{busy ? "Working…" : "Import"}</button>
        {file ? <button type="button" className={ghostBtn} disabled={busy} onClick={() => check()}>Check again</button> : null}
      </div>
    </SectionCard>
  );
}
