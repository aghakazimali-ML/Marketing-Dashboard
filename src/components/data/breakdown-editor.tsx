"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/client/api";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { BREAKDOWN_FIELDS } from "@/lib/manual/fields";
import { ghostBtn, inputClass, labelClass, NumberGrid, Notice, primaryBtn, SourceBadge, TextField, fmtNum, toInputs } from "./common";

type Row = { id: string; kind: "SOURCE" | "LANDING_PAGE"; key: string; users: number | null; sessions: number | null; bounceRate: number | null; source: string | null };

export function BreakdownEditor({ channelId, date }: { channelId: string; date: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [type, setType] = useState<"SOURCE" | "LANDING_PAGE">("SOURCE");
  const [key, setKey] = useState("");
  const [values, setValues] = useState<Record<string, string>>(() => toInputs(BREAKDOWN_FIELDS, null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    if (!channelId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    try {
      setRows((await apiRequest<{ rows: Row[] }>(`/api/manual/breakdown?channelId=${channelId}&date=${date}`)).rows);
    } catch {
      setRows([]);
    }
  }, [channelId, date]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data when the day changes
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/manual/breakdown", { method: "PUT", body: JSON.stringify({ channelId, date, type, key, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== "")) }) });
      setKey("");
      setValues(toInputs(BREAKDOWN_FIELDS, null));
      await load();
      toast.push({ kind: "success", title: "Row saved" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await apiRequest(`/api/manual/breakdown?id=${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
    }
  }

  return (
    <SectionCard title="Traffic sources & landing pages" subtitle={`Rows for ${date}. Use a source such as “google / organic”, or a page path such as “/pricing”.`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="bd-type" className={labelClass}>Type</label>
          <select id="bd-type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className={inputClass}>
            <option value="SOURCE">Traffic source</option>
            <option value="LANDING_PAGE">Landing page</option>
          </select>
        </div>
        <TextField label={type === "SOURCE" ? "Source" : "Page path"} value={key} onChange={setKey} placeholder={type === "SOURCE" ? "google / organic" : "/pricing"} />
      </div>
      <div className="mt-3"><NumberGrid fields={BREAKDOWN_FIELDS} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} /></div>
      {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
      <button type="button" className={`${primaryBtn} mt-4`} disabled={busy || !key.trim()} onClick={save}>{busy ? "Saving…" : "Add / update row"}</button>

      {rows.length > 0 ? (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-sm">
            <thead className="text-xs text-muted"><tr><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Type</th><th className="py-2 pr-3 font-medium">Users</th><th className="py-2 pr-3 font-medium">Sessions</th><th className="py-2 pr-3 font-medium">Source</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="max-w-[220px] truncate py-2 pr-3" title={r.key}>{r.key}</td>
                  <td className="py-2 pr-3 text-muted">{r.kind === "SOURCE" ? "Source" : "Page"}</td>
                  <td className="py-2 pr-3 tabular-nums">{fmtNum(r.users)}</td>
                  <td className="py-2 pr-3 tabular-nums">{fmtNum(r.sessions)}</td>
                  <td className="py-2 pr-3"><SourceBadge source={r.source} /></td>
                  <td className="py-2 text-right"><button type="button" className={ghostBtn} onClick={() => remove(r.id)} aria-label={`Delete ${r.key}`}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </SectionCard>
  );
}
