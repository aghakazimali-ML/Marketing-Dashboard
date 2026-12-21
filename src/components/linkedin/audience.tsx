"use client";

import { useEffect, useState } from "react";
import { SectionCard } from "@/components/ui/section-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { AUDIENCE_DIMENSIONS, AUDIENCE_LABEL, type AudienceDimension } from "@/lib/linkedin/labels";
import { formatMetric } from "@/lib/metrics/format";

type Row = { key: string; followers: number };
type Page = { channelId: string; name: string; asOf: string; tables: Record<AudienceDimension, Row[]> };

/** Who follows each page (from the imported LinkedIn follower exports), as of the day it was exported. */
export function LinkedInAudience({ channelId }: { channelId?: string } = {}) {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [id, setId] = useState("");
  const [dim, setDim] = useState<AudienceDimension>("LOCATION");

  useEffect(() => {
    let off = false;
    fetch("/api/linkedin-audience", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ pages: Page[] }>) : Promise.reject()))
      .then((d) => !off && setPages(d.pages))
      .catch(() => !off && setPages([]));
    return () => {
      off = true;
    };
  }, []);

  if (!pages?.length) return null;
  const list = channelId ? pages.filter((p) => p.channelId === channelId) : pages;
  if (!list.length) return null;
  const page = list.find((p) => p.channelId === id) ?? list[0];
  const rows = page.tables[dim] ?? [];
  const total = rows.reduce((s, r) => s + r.followers, 0);
  const cols: Column<Row>[] = [
    { key: "key", header: AUDIENCE_LABEL[dim], render: (r) => <span className="font-medium">{r.key}</span> },
    { key: "followers", header: "Followers", align: "right", sortable: true, sortValue: (r) => r.followers, render: (r) => formatMetric(r.followers) },
    { key: "share", header: "Share", align: "right", render: (r) => (total ? `${((r.followers / total) * 100).toFixed(1)}%` : "—") },
  ];

  return (
    <SectionCard title="Follower breakdown" subtitle={`From the imported LinkedIn exports, as of ${page.asOf}. Not affected by the date picker. Share is of the rows listed.`}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {channelId ? null : (
          <>
            <label htmlFor="li-aud-page" className="text-sm text-muted">Page</label>
            <select id="li-aud-page" value={page.channelId} onChange={(e) => setId(e.target.value)} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink">
              {list.map((p) => <option key={p.channelId} value={p.channelId}>{p.name}</option>)}
            </select>
          </>
        )}
        <div role="tablist" aria-label="Breakdown" className="flex flex-wrap gap-1 rounded-full border border-line bg-card p-1">
          {AUDIENCE_DIMENSIONS.map((d) => (
            <button key={d} role="tab" type="button" aria-selected={dim === d} onClick={() => setDim(d)} className={`rounded-full px-3 py-1.5 text-sm font-medium ${dim === d ? "bg-teal-600 text-on-accent" : "text-muted hover:text-ink"}`}>{AUDIENCE_LABEL[d]}</button>
          ))}
        </div>
      </div>
      <DataTable columns={cols} rows={rows} rowKey={(r) => r.key} caption={`Followers by ${AUDIENCE_LABEL[dim].toLowerCase()}`} pageSize={15} />
    </SectionCard>
  );
}
