"use client";

import { useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { STAT_LABEL, type StatKind } from "@/lib/analytics/labels";
import type { AnalyticsSummary as ImportSummary } from "@/lib/analytics/store";
import { Notice, TextField, ghostBtn, labelClass, primaryBtn, fmtNum, type Channel } from "./common";

const NEW = "__new__";

export function AnalyticsUpload({ channels, onImported }: { channels: Channel[]; onImported: () => void }) {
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
    const res = await fetch("/api/manual/analytics", { method: "POST", body: form, credentials: "same-origin" });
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
      toast.push({ kind: "success", title: "Google Analytics data imported", body: `${done.days} days, ${done.periodStart} to ${done.periodEnd}.` });
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  const needName = siteId === NEW && !newName.trim();

  return (
    <SectionCard title="Google Analytics export" subtitle="In GA4 open Reports → Reports snapshot, set the dates, then Share → Download file → Download CSV, and upload that .csv here.">
      <div className="grid gap-3 sm:grid-cols-2">
        {sites.length > 0 ? (
          <div>
            <label htmlFor="ga-site" className={labelClass}>Website</label>
            <select id="ga-site" value={siteId} onChange={(e) => { setSiteId(e.target.value); setSummary(null); }} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
              {sites.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW}>New website…</option>
            </select>
          </div>
        ) : null}
        {siteId === NEW ? <TextField label="Website name" value={newName} onChange={setNewName} placeholder="example.com" /> : null}
      </div>
      <p className="mt-2 text-xs text-muted">The data is stored under this website, so you can filter any date range on the Website page and compare it with earlier periods.</p>

      <div className="mt-4">
        <label htmlFor="ga-file" className={labelClass}>Export file (.csv)</label>
        <input id="ga-file" type="file" accept=".csv,text/csv" disabled={busy || needName} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) void check(f); }} className="text-sm" />
      </div>

      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      {summary ? (
        <div className="mt-4 space-y-2">
          <Notice tone={summary.written ? "ok" : "info"}>
            {summary.written ? "Imported. " : "Looks good. "}
            <strong>{summary.periodStart}</strong> to <strong>{summary.periodEnd}</strong> {summary.days ? ` · ${summary.days} days of users (${fmtNum(summary.totals.users)} active-user days, ${fmtNum(summary.totals.newUsers)} new users)` : " · period tables only"}
          </Notice>
          <p className="text-xs text-muted">
            Also found: {(Object.entries(summary.tables) as [StatKind, number][]).map(([k, n]) => `${STAT_LABEL[k]} (${fmtNum(n)})`).join(", ") || "no period tables"}.
          </p>
          {!summary.written && summary.replacesDays > 0 ? (
            <Notice>{summary.replacesDays} of these days are already stored from an earlier import. Importing replaces them with this file.</Notice>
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
