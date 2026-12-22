"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/client/api";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { SOCIAL_FIELDS, WEBSITE_FIELDS, type Period } from "@/lib/manual/fields";
import { ChannelSelect, ghostBtn, NumberGrid, Notice, primaryBtn, SourceBadge, TextField, defaultDay, todayDay, fmtNum, toInputs, type Channel } from "./common";
import { BreakdownEditor } from "./breakdown-editor";

type Row = Record<string, unknown> & { date: string; source: string | null };

export function DailyForm({ kind, channels }: { kind: "social" | "website"; channels: Channel[] }) {
  const fields = kind === "social" ? SOCIAL_FIELDS : WEBSITE_FIELDS;
  const list = useMemo(() => channels.filter((c) => (kind === "website" ? c.platform === "WEBSITE" : c.platform !== "WEBSITE")), [channels, kind]);
  const [channelId, setChannelId] = useState(list[0]?.id ?? "");
  const [date, setDate] = useState(defaultDay());
  const [period, setPeriod] = useState<Period>("day");
  const [overwrite, setOverwrite] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => toInputs(fields, null));
  const [existing, setExisting] = useState<Row | null>(null);
  const [recent, setRecent] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

  const loadRecent = useCallback(async () => {
    if (!channelId) return;
    try {
      setRecent((await apiRequest<{ rows: Row[] }>(`/api/manual/daily?kind=${kind}&channelId=${channelId}`)).rows);
    } catch {
      setRecent([]);
    }
  }, [kind, channelId]);

  // Prefill from whatever is stored for this channel and day.
  useEffect(() => {
    if (period !== "day" || !channelId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let cancelled = false;
    (async () => {
      try {
        const { row } = await apiRequest<{ row: Row | null }>(`/api/manual/daily?kind=${kind}&channelId=${channelId}&date=${date}`);
        if (cancelled) return;
        setExisting(row);
        setValues(toInputs(fields, row));
      } catch {
        if (!cancelled) setExisting(null);
      }
    })();
    return () => { cancelled = true; };
  }, [kind, channelId, date, fields, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data when the channel changes
    void loadRecent();
  }, [loadRecent]);

  if (list.length === 0) {
    return <Notice>{kind === "website" ? "Add a website under Pages first, or use Import CSV with “create missing channels”." : "Add a page under Pages first, or use Import CSV with “create missing channels”."}</Notice>;
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiRequest<{ days?: number; replaced?: number }>("/api/manual/daily", { method: "PUT", body: JSON.stringify({ kind, channelId, date, period, overwrite, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== "")) }) });
      toast.push({ kind: "success", title: "Saved", body: period === "day" ? `${date} is now a manual entry.` : `Spread over ${r.days} days${r.replaced ? `, replacing ${r.replaced} that already had numbers` : ""}.` });
      if (period !== "day") { await loadRecent(); setBusy(false); return; }
      const { row } = await apiRequest<{ row: Row | null }>(`/api/manual/daily?kind=${kind}&channelId=${channelId}&date=${date}`);
      setExisting(row);
      await loadRecent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({ title: `Delete ${date}?`, body: "This removes the stored numbers for this day.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await apiRequest(`/api/manual/daily?kind=${kind}&channelId=${channelId}&date=${date}`, { method: "DELETE" });
      setExisting(null);
      setValues(toInputs(fields, null));
      await loadRecent();
      toast.push({ kind: "success", title: "Deleted" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
    } finally {
      setBusy(false);
    }
  }

  const keyCols = fields.slice(0, kind === "social" ? 4 : 3);

  return (
    <div className="space-y-5">
      <SectionCard title={kind === "social" ? "Add numbers" : "Add website numbers"} subtitle="Fill only what you know. Blank fields stay as they are. New numbers are added to what is stored; nothing is removed.">
        <div role="tablist" aria-label="Period" className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-full border border-line bg-card p-1">
          {(["day", "week", "month"] as const).map((p) => (
            <button key={p} role="tab" type="button" aria-selected={period === p} onClick={() => { setPeriod(p); setOverwrite(false); setError(null); }} className={`rounded-full px-4 py-1.5 text-sm font-medium ${period === p ? "bg-teal-600 text-on-accent" : "text-muted hover:text-ink"}`}>
              {p === "day" ? "Daily" : p === "week" ? "Weekly" : "Monthly"}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <ChannelSelect channels={list} value={channelId} onChange={setChannelId} label={kind === "social" ? "Channel" : "Website"} />
          {period === "month"
            ? <TextField label="Month" type="month" value={date.slice(0, 7)} max={todayDay().slice(0, 7)} onChange={(v) => v && setDate(`${v}-01`)} />
            : <TextField label={period === "week" ? "Week starting (7 days)" : "Date"} type="date" value={date} max={todayDay()} onChange={setDate} />}
        </div>
        {period === "day" ? (
          <div className="my-4 flex items-center gap-2 text-sm text-muted">
            {existing ? <>Stored for this day: <SourceBadge source={existing.source} /></> : "Nothing stored for this day yet."}
          </div>
        ) : (
          <div className="my-4 space-y-2 text-sm text-muted">
            <p>Enter the <strong>totals for the whole {period}</strong>. They are spread evenly across its days and add up to exactly what you type. Followers is the count at the end of the {period}.</p>
            <label className="flex items-center gap-2 text-ink"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Replace days that already have numbers</label>
          </div>
        )}
        <NumberGrid fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
        {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy} onClick={save}>{busy ? "Saving…" : period === "day" ? "Save day" : `Save ${period}`}</button>
          {period === "day" && existing ? <button type="button" className={ghostBtn} disabled={busy} onClick={remove}>Delete day</button> : null}
        </div>
      </SectionCard>

      {kind === "website" && period === "day" ? <BreakdownEditor channelId={channelId} date={date} /> : null}

      <SectionCard title="Recent days" subtitle="Click a row to edit that day.">
        {recent.length === 0 ? (
          <p className="text-sm text-muted">No days stored for this channel yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="py-2 pr-3 font-medium">Date</th>{keyCols.map((f) => <th key={f.key} className="py-2 pr-3 font-medium">{f.label}</th>)}<th className="py-2 font-medium">Source</th></tr>
              </thead>
              <tbody>
                {recent.map((r) => {
                  const d = String(r.date).slice(0, 10);
                  return (
                    <tr key={d} className="cursor-pointer border-t border-line hover:bg-sand-50" onClick={() => setDate(d)}>
                      <td className="py-2 pr-3 tabular-nums">{d}</td>
                      {keyCols.map((f) => <td key={f.key} className="py-2 pr-3 tabular-nums">{fmtNum(r[f.key])}</td>)}
                      <td className="py-2"><SourceBadge source={r.source} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
