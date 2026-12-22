"use client";

import { useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import type { FacebookSummary as ImportSummary } from "@/lib/facebook/store";
import { Notice, TextField, ghostBtn, labelClass, primaryBtn, fmtNum, type Channel } from "./common";

const NEW = "__new__";

export function FacebookUpload({ channels, onImported, platform = "FACEBOOK" }: { channels: Channel[]; onImported: () => void; platform?: "FACEBOOK" | "INSTAGRAM" }) {
  const ig = platform === "INSTAGRAM";
  const noun = ig ? "Instagram" : "Facebook";
  const pages = channels.filter((c) => c.platform === platform);
  const [pageId, setPageId] = useState(pages[0]?.id ?? NEW);
  const [newName, setNewName] = useState("");
  const [total, setTotal] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function send(fs: File[], dryRun: boolean) {
    const form = new FormData();
    for (const f of fs) form.append("files", f);
    form.append("dryRun", String(dryRun));
    form.append("platform", platform);
    if (total.trim()) form.append("totalFollowers", total);
    if (pageId === NEW) form.append("newName", newName);
    else form.append("channelId", pageId);
    const res = await fetch("/api/manual/facebook", { method: "POST", body: form, credentials: "same-origin" });
    const body = (await res.json().catch(() => ({}))) as ImportSummary & { error?: string };
    if (!res.ok) throw new Error(body.error ?? "Those files could not be read.");
    return body;
  }

  async function check(fs: File[] = files) {
    if (!fs.length) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      setSummary(await send(fs, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Those files could not be read.");
    } finally {
      setBusy(false);
    }
  }

  async function doImport() {
    if (!files.length) return;
    setBusy(true);
    setError(null);
    try {
      const done = await send(files, false);
      setSummary(done);
      setFiles([]);
      toast.push({ kind: "success", title: `${noun} data imported`, body: `${done.days} days, ${done.periodStart} to ${done.periodEnd}.` });
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  const needName = pageId === NEW && !newName.trim();

  return (
    <SectionCard title={`${noun} export`} subtitle={`In Meta Business Suite open Insights, pick the dates, and export each metric as .csv (Views, ${ig ? "Reach, " : ""}Visits, Link clicks, Follows, Interactions). Select all the files together, including the Content (posts) export if you have it.`}>
      <div className="grid gap-3 sm:grid-cols-2">
        {pages.length > 0 ? (
          <div>
            <label htmlFor="fb-page" className={labelClass}>{ig ? "Instagram account" : "Facebook page"}</label>
            <select id="fb-page" value={pageId} onChange={(e) => { setPageId(e.target.value); setSummary(null); }} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
              {pages.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW}>{ig ? "New account…" : "New page…"}</option>
            </select>
          </div>
        ) : null}
        {pageId === NEW ? <TextField label={ig ? "Account name" : "Page name"} value={newName} onChange={setNewName} placeholder="NETS International" /> : null}
      </div>

      <div className="mt-4 max-w-xs">
        <TextField label={`Total followers today (optional)`} value={total} onChange={(v) => { setTotal(v); setSummary(null); }} placeholder="51900" />
        <p className="mt-1 text-xs text-muted">Meta files only give new follows per day. Enter today&apos;s total (for example 51900) and the running total is worked out for every day.</p>
      </div>

      <div className="mt-4">
        <label htmlFor="fb-files" className={labelClass}>Export files (.csv)</label>
        <input id="fb-files" type="file" multiple accept=".csv,text/csv" disabled={busy || needName} onChange={(e) => { const fs = Array.from(e.target.files ?? []); setFiles(fs); if (fs.length) void check(fs); }} className="text-sm" />
      </div>

      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      {summary ? (
        <div className="mt-4 space-y-2">
          <Notice tone={summary.written ? "ok" : "info"}>
            {summary.written ? "Imported. " : "Looks good. "}
            <strong>{summary.periodStart}</strong> to <strong>{summary.periodEnd}</strong> · {fmtNum(summary.days)} days{summary.posts ? ` · ${fmtNum(summary.posts)} posts` : ""} · {summary.channel.name}
          </Notice>
          <p className="text-xs text-muted">{summary.files.map((f) => `${f.label}: ${fmtNum(f.total)}`).join(" · ")}</p>
          {!summary.written && summary.replacesDays > 0 ? <Notice>{summary.replacesDays} of these days are already stored from an earlier import. Importing replaces those numbers.</Notice> : null}
          {summary.warnings.map((w) => <p key={w} className="text-xs text-muted">Note: {w}</p>)}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !files.length || !summary || summary.written || needName} onClick={doImport}>{busy ? "Working…" : "Import"}</button>
        {files.length ? <button type="button" className={ghostBtn} disabled={busy} onClick={() => check()}>Check again</button> : null}
      </div>
    </SectionCard>
  );
}
