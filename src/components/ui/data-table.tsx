"use client";

import clsx from "clsx";
import { useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

export type Column<T> = {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  sortable?: boolean;
  /** Return null for "no value": those rows always sort last. */
  sortValue?: (row: T) => string | number | null;
  render: (row: T) => React.ReactNode;
  className?: string;
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  highlightBest,
  getHighlightValue,
  caption,
  emptyMessage = "No data for this period.",
  pageSize,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  highlightBest?: boolean;
  getHighlightValue?: (row: T) => number | null;
  /** Accessible table name. */
  caption?: string;
  emptyMessage?: string;
  /** Show this many rows first, with a "Show more" button for the rest. */
  pageSize?: number;
}) {
  const sortId = useId();
  const [shown, setShown] = useState(pageSize ?? Infinity);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    const get = col?.sortValue;
    if (!get) return rows;
    return [...rows].sort((a, b) => {
      const av = get(a);
      const bv = get(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "desc" ? -cmp : cmp;
    });
  }, [rows, sortKey, sortDir, columns]);

  const bestId = useMemo(() => {
    if (!highlightBest || !getHighlightValue) return null;
    const scored = sorted.filter((r) => getHighlightValue(r) !== null);
    if (!scored.length) return null;
    return rowKey(scored.reduce((best, r) => ((getHighlightValue(r) as number) > (getHighlightValue(best) as number) ? r : best)));
  }, [sorted, highlightBest, getHighlightValue, rowKey]);

  function onSort(col: Column<T>) {
    if (!col.sortable) return;
    if (sortKey === col.key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(col.key);
      setSortDir("desc");
    }
  }

  const visible = sorted.slice(0, shown);
  const sortable = columns.filter((c) => c.sortable);
  const [first, ...rest] = columns;

  return (
    <div className="crazy-card overflow-hidden rounded-xl border border-white/50">
      {/* Phones: each row becomes a small card (name on top, the other columns as label and value) instead of a wide table. */}
      <div className="sm:hidden">
        {sortable.length ? (
          <div className="flex items-center gap-2 border-b border-line/80 px-3 py-2 text-xs text-muted">
            <label htmlFor={sortId}>Sort by</label>
            <select id={sortId} value={sortKey ?? ""} onChange={(e) => { setSortKey(e.target.value || null); setSortDir("desc"); }} className="min-h-9 flex-1 rounded-full border border-line bg-card px-3 text-sm text-ink">
              <option value="">Default</option>
              {sortable.map((c) => <option key={c.key} value={c.key}>{c.header}</option>)}
            </select>
            {sortKey ? (
              <button type="button" onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))} aria-label={sortDir === "desc" ? "Sorted high to low, switch" : "Sorted low to high, switch"} className="flex size-9 items-center justify-center rounded-full border border-line bg-card">
                {sortDir === "desc" ? <ArrowDown size={14} aria-hidden="true" /> : <ArrowUp size={14} aria-hidden="true" />}
              </button>
            ) : null}
          </div>
        ) : null}
        <ul>
          {visible.map((row) => {
            const id = rowKey(row);
            return (
              <li key={id} className={clsx("border-t border-line/80 first:border-t-0 px-4 py-3", bestId === id && "bg-accent-tint")}>
                <div className="min-w-0 break-words text-sm font-medium text-navy-900">{first?.render(row)}{bestId === id ? <span className="sr-only"> (highest value)</span> : null}</div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {rest.map((col) => (
                    <div key={col.key} className="min-w-0">
                      <dt className="text-[11px] text-muted">{col.header}</dt>
                      <dd className="break-words text-sm tabular-nums text-ink">{col.render(row)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
          {sorted.length === 0 ? <li className="px-3 py-10 text-center text-sm text-muted">{emptyMessage}</li> : null}
        </ul>
      </div>
      <div className="hidden overflow-x-auto sm:block">
      <table className="min-w-full text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="table-head text-left">
          <tr>
            {columns.map((col) => {
              const active = sortKey === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={col.sortable ? (active ? (sortDir === "desc" ? "descending" : "ascending") : "none") : undefined}
                  className={clsx(
                    "px-4 py-3 text-xs font-medium text-muted whitespace-nowrap",
                    col.align === "right" && "text-right",
                    col.align === "center" && "text-center",
                    col.className
                  )}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => onSort(col)}
                      className={clsx("inline-flex items-center gap-1 hover:text-navy-900", col.align === "right" && "flex-row-reverse")}
                    >
                      {col.header}
                      {active ? (
                        sortDir === "desc" ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />
                      ) : (
                        <ChevronsUpDown size={12} aria-hidden="true" className="opacity-50" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => {
            const id = rowKey(row);
            return (
              <tr key={id} className={clsx("border-t border-line/80", bestId === id && "bg-accent-tint")}>
                {columns.map((col, ci) => (
                  <td
                    key={col.key}
                    className={clsx(
                      "px-4 py-3 whitespace-nowrap tabular-nums",
                      col.align === "right" && "text-right",
                      col.align === "center" && "text-center",
                      col.className
                    )}
                  >
                    {col.render(row)}
                    {ci === 0 && bestId === id ? <span className="sr-only"> (highest value)</span> : null}
                  </td>
                ))}
              </tr>
            );
          })}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-10 text-center text-muted">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      {sorted.length > shown ? (
        <div className="flex items-center justify-between gap-3 border-t border-line/80 px-4 py-3 text-xs text-muted">
          <span>Showing {shown.toLocaleString()} of {sorted.length.toLocaleString()}</span>
          <button type="button" onClick={() => setShown((n) => n + (pageSize ?? 50) * 2)} className="rounded-full border border-line bg-card px-3 py-1.5 font-medium text-ink hover:bg-sand-100">Show more</button>
        </div>
      ) : null}
    </div>
  );
}
