"use client";

import { useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { AUDIENCE_LABEL, type AudienceDimension } from "@/lib/linkedin/labels";
import type { LinkedInSummary } from "@/lib/linkedin/store";
import { Notice, ghostBtn, labelClass, primaryBtn, fmtNum } from "./common";

export function LinkedInUpload({ onImported }: { onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<LinkedInSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function send(f: File, dryRun: boolean, nameMap: Record<string, string>) {
    const form = new FormData();
    form.append("file", f);
    form.append("dryRun", String(dryRun));
    form.append("names", JSON.stringify(nameMap));
    const res = await fetch("/api/manual/linkedin", { method: "POST", body: form, credentials: "same-origin" });
    const body = (await res.json().catch(() => ({}))) as LinkedInSummary & { error?: string };
    if (!res.ok) throw new Error(body.error ?? "That file could not be read.");
    return body;
  }

  async function check(f: File | null = file, nameMap = names) {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const s = await send(f, true, nameMap);
      setSummary(s);
      setNames((cur) => ({ ...Object.fromEntries(s.regions.map((r) => [r.region, r.channelName])), ...cur }));
    } catch (e) {
      setSummary(null);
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
      const done = await send(file, false, names);
      setSummary(done);
      setFile(null);
      toast.push({ kind: "success", title: "LinkedIn data imported", body: `${done.regions.length} pages.` });
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title="LinkedIn page exports" subtitle="Zip the folder of LinkedIn exports (a content and a followers .xls for each page, one folder per page) and upload the .zip. Each page is stored as its own LinkedIn page.">
      <div>
        <label htmlFor="li-file" className={labelClass}>Export file (.zip)</label>
        <input id="li-file" type="file" accept=".zip,application/zip" disabled={busy} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setSummary(null); setNames({}); if (f) void check(f, {}); }} className="text-sm" />
      </div>
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      {summary ? (
        <div className="mt-4 space-y-3">
          <Notice tone={summary.written ? "ok" : "info"}>{summary.written ? "Imported. " : "Looks good. "}{summary.regions.length} pages found.</Notice>
          <div className="space-y-3">
            {summary.regions.map((r) => (
              <div key={r.region} className="rounded-xl border border-line p-3">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div>
                    <label htmlFor={`li-${r.region}`} className={labelClass}>{r.region} is stored as</label>
                    <input id={`li-${r.region}`} value={names[r.region] ?? r.channelName} disabled={busy || summary.written} maxLength={120} onChange={(e) => setNames({ ...names, [r.region]: e.target.value })} onBlur={() => !summary.written && void check()} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink" />
                  </div>
                  <span className="text-xs text-muted">{r.channelExists ? "Existing page" : "New page"}</span>
                </div>
                <p className="mt-2 text-xs text-muted">
                  {r.periodStart} to {r.periodEnd} · {fmtNum(r.days)} days · {fmtNum(r.totals.impressions)} impressions · {fmtNum(r.totals.clicks)} clicks · {fmtNum(r.totals.reactions)} reactions · {fmtNum(r.totals.newFollowers)} new followers · {fmtNum(r.posts)} posts
                </p>
                <p className="text-xs text-muted">Followers by: {(Object.entries(r.audience) as [AudienceDimension, number][]).map(([d, n]) => `${AUDIENCE_LABEL[d].toLowerCase()} (${n})`).join(", ")}</p>
                {!summary.written && r.replacesDays > 0 ? <p className="text-xs text-muted">{r.replacesDays} days are already stored from an earlier import and are replaced.</p> : null}
                {r.warnings.map((w) => <p key={w} className="text-xs text-muted">Note: {w}.</p>)}
              </div>
            ))}
          </div>
          {summary.warnings.map((w) => <p key={w} className="text-xs text-muted">Note: {w}</p>)}
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !file || !summary || summary.written} onClick={doImport}>{busy ? "Working…" : "Import"}</button>
        {file ? <button type="button" className={ghostBtn} disabled={busy} onClick={() => check()}>Check again</button> : null}
      </div>
    </SectionCard>
  );
}
