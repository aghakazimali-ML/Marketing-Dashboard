"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/client/api";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { SOCIAL_FIELDS, WEBSITE_FIELDS } from "@/lib/manual/fields";
import { ChannelSelect, ghostBtn, NumberGrid, Notice, primaryBtn, SourceBadge, TextField, defaultDay, todayDay, fmtNum, toInputs, type Channel } from "./common";
import { BreakdownEditor } from "./breakdown-editor";

type Row = Record<string, unknown> & { date: string; source: string | null };

export function DailyForm({ kind, channels }: { kind: "social" | "website"; channels: Channel[] }) {
  const fields = kind === "social" ? SOCIAL_FIELDS : WEBSITE_FIELDS;
  const list = useMemo(() => channels.filter((c) => (kind === "website" ? c.platform === "WEBSITE" : c.platform !== "WEBSITE")), [channels, kind]);
  const [channelId, setChannelId] = useState(list[0]?.id ?? "");
  const [date, setDate] = useState(defaultDay());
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
    if (!channelId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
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
  }, [kind, channelId, date, fields]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data when the channel changes
    void loadRecent();
  }, [loadRecent]);

  if (list.length === 0) {
    return <Notice>{kind === "website" ? "Add a website under Pages & Fetch first, or use Import CSV with “create missing channels”." : "Add a channel under Pages & Fetch first, or use Import CSV with “create missing channels”."}</Notice>;
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/manual/daily", { method: "PUT", body: JSON.stringify({ kind, channelId, date, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== "")) }) });
      toast.push({ kind: "success", title: "Saved", body: `${date} is now a manual entry.` });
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
    const ok = await confirm({ title: `Delete ${date}?`, body: "This removes the stored numbers for this day. A fetch may fill it again if it is within the fetch window.", confirmLabel: "Delete", danger: true });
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
      <SectionCard title={kind === "social" ? "Daily numbers" : "Daily website numbers"} subtitle="Fill only what you know. Blank fields stay as they are. Manual days are never overwritten by a fetch.">
        <div className="grid gap-3 sm:grid-cols-2">
          <ChannelSelect channels={list} value={channelId} onChange={setChannelId} label={kind === "social" ? "Channel" : "Website"} />
          <TextField label="Date" type="date" value={date} max={todayDay()} onChange={setDate} />
        </div>
        <div className="my-4 flex items-center gap-2 text-sm text-muted">
          {existing ? <>Stored for this day: <SourceBadge source={existing.source} /></> : "Nothing stored for this day yet."}
        </div>
        <NumberGrid fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
        {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save day"}</button>
          {existing ? <button type="button" className={ghostBtn} disabled={busy} onClick={remove}>Delete day</button> : null}
        </div>
      </SectionCard>

      {kind === "website" ? <BreakdownEditor channelId={channelId} date={date} /> : null}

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
