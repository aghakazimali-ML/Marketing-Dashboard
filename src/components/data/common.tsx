"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import clsx from "clsx";
import { apiRequest } from "@/lib/client/api";
import { MANUAL_SOURCE, dayString, type FieldDef } from "@/lib/manual/fields";

export const inputClass = "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink";
export const labelClass = "mb-1 block text-xs font-medium text-muted";
export const primaryBtn = "rounded-full bg-teal-600 px-5 py-2.5 text-sm font-semibold text-on-accent hover:bg-teal-500 disabled:opacity-50";
export const ghostBtn = "rounded-full border border-line bg-card px-4 py-2.5 text-sm font-medium hover:bg-sand-100 disabled:opacity-50";

export type Channel = { id: string; platform: string; name: string; isActive: boolean };

const PLATFORM_LABEL: Record<string, string> = { LINKEDIN: "LinkedIn", FACEBOOK: "Facebook", INSTAGRAM: "Instagram", YOUTUBE: "YouTube", WEBSITE: "Website" };
export const platformName = (p: string) => PLATFORM_LABEL[p] ?? p;

/** Yesterday (UTC) is the most useful default: today's numbers are rarely final. */
export const defaultDay = () => dayString(new Date(Date.now() - 86_400_000));
export const todayDay = () => dayString(new Date());

export function useChannels() {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setChannels((await apiRequest<{ channels: Channel[] }>("/api/channels")).channels);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load channels.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data on mount
    void load();
  }, [load]);
  return { channels, error, reload: load };
}

export function ChannelSelect({ channels, value, onChange, label = "Channel" }: { channels: Channel[]; value: string; onChange: (id: string) => void; label?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>{platformName(c.platform)} · {c.name}</option>
        ))}
      </select>
    </div>
  );
}

export function TextField({ label, value, onChange, type = "text", placeholder, max, hint, required }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; max?: string; hint?: string; required?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input id={id} type={type} value={value} max={max} required={required} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputClass} />
      {hint ? <p className="mt-1 text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** A grid of number inputs, one per field. Blank means "not provided". */
export function NumberGrid({ fields, values, onChange }: { fields: FieldDef[]; values: Record<string, string>; onChange: (key: string, v: string) => void }) {
  const base = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map((f) => (
        <div key={f.key}>
          <label htmlFor={`${base}-${f.key}`} className={labelClass}>{f.label}</label>
          <input
            id={`${base}-${f.key}`}
            inputMode={f.kind === "int" ? "numeric" : "decimal"}
            autoComplete="off"
            value={values[f.key] ?? ""}
            onChange={(e) => onChange(f.key, e.target.value)}
            aria-describedby={f.hint ? `${base}-${f.key}-hint` : undefined}
            className={clsx(inputClass, "tabular-nums")}
          />
          {f.hint ? <p id={`${base}-${f.key}-hint`} className="mt-1 text-[11px] text-muted">{f.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

/** Where a stored row came from. */
export function SourceBadge({ source }: { source: string | null | undefined }) {
  if (!source) return null;
  const manual = source === MANUAL_SOURCE;
  const demo = source === "demo";
  return (
    <span className={clsx("inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold", manual ? "bg-accent-tint text-teal-600" : "bg-sand-100 text-muted")}>
      {manual ? "Manual" : demo ? "Demo" : "Fetched"}
    </span>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" | "ok" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={clsx("rounded-2xl border px-4 py-3 text-sm", tone === "error" ? "border-down/40 bg-down/5 text-down" : tone === "ok" ? "border-up/40 bg-up/10 text-up" : "border-line bg-sand-50 text-muted")}>
      {children}
    </p>
  );
}

/** Values as the inputs show them (strings). */
export const toInputs = (fields: FieldDef[], row: Record<string, unknown> | null | undefined): Record<string, string> =>
  Object.fromEntries(fields.map((f) => [f.key, row && typeof row[f.key] === "number" ? String(row[f.key]) : ""]));

export const fmtNum = (n: unknown) => (typeof n === "number" ? n.toLocaleString("en-US") : "—");
