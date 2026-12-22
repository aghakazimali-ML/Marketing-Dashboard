"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { CheckCircle2, XCircle } from "lucide-react";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { apiRequest } from "@/lib/client/api";

type Entry = { id: string; createdAt: string; actor: string | null; role: string | null; action: string; target: string | null; success: boolean; ip: string | null };

/** Admin-only audit trail: logins, invites, role changes, credential changes, fetches. */
export function AuditLog() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after?: string | null) => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ limit: "25" });
      if (after) q.set("cursor", after);
      const r = await apiRequest<{ entries: Entry[]; nextCursor: string | null }>(`/api/audit?${q}`);
      setEntries((prev) => (after ? [...prev, ...r.entries] : r.entries));
      setCursor(r.nextCursor);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the audit log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data / syncs external state on mount
    void load();
  }, [load]);

  return (
    <SectionCard title="Audit log" subtitle="Security-relevant events, newest first">
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {loading && !entries.length ? (
        <TableSkeleton />
      ) : entries.length === 0 ? (
        <EmptyState title="No events yet" />
      ) : (
        <div className="overflow-x-auto">
          <table className="stack-table min-w-full text-sm">
            <caption className="sr-only">Audit log</caption>
            <thead className="table-head text-left">
              <tr>
                {["When", "Who", "Action", "Target", "Result", "IP"].map((h) => (
                  <th key={h} scope="col" className="px-3 py-3 text-[11px] font-semibold text-muted uppercase whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-line/80 align-top">
                  <td data-label="When" className="px-3 py-2 whitespace-nowrap text-muted">{format(new Date(e.createdAt), "MMM d, HH:mm:ss")}</td>
                  <td data-label="Who" className="px-3 py-2">{e.actor ?? "—"}{e.role ? <span className="ml-1 text-xs text-muted">({e.role.toLowerCase()})</span> : null}</td>
                  <td data-label="Action" className="px-3 py-2 font-mono text-xs">{e.action}</td>
                  <td data-label="Target" className="max-w-[16rem] truncate px-3 py-2 text-muted" title={e.target ?? undefined}>{e.target ?? "—"}</td>
                  <td data-label="Result" className="px-3 py-2">
                    {e.success ? <span className="inline-flex items-center gap-1 text-up"><CheckCircle2 size={13} aria-hidden="true" /> OK</span> : <span className="inline-flex items-center gap-1 text-down"><XCircle size={13} aria-hidden="true" /> Failed</span>}
                  </td>
                  <td data-label="IP" className="px-3 py-2 font-mono text-xs text-muted">{e.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cursor ? (
        <button type="button" disabled={loading} onClick={() => void load(cursor)} className="mt-3 rounded-full border border-line px-3 py-1.5 text-xs font-medium hover:bg-sand-100 disabled:opacity-50">
          {loading ? "Loading…" : "Load more"}
        </button>
      ) : null}
    </SectionCard>
  );
}
