"use client";

import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, TableSkeleton } from "@/components/ui/states";
import { PlatformBadge } from "@/components/ui/platform-badge";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { apiRequest } from "@/lib/client/api";

export type ChannelRow = {
  id: string;
  platform: string;
  name: string;
  handle: string | null;
  pageUrl: string | null;
  notes: string | null;
  isActive: boolean;
};

const PLATFORMS = [
  { value: "LINKEDIN", label: "LinkedIn" },
  { value: "FACEBOOK", label: "Facebook" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "YOUTUBE", label: "YouTube" },
  { value: "WEBSITE", label: "Website" },
] as const;

const emptyForm = { platform: "LINKEDIN" as string, name: "", handle: "", pageUrl: "", notes: "" };
const input = "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink";

export function PagesManager() {
  const confirm = useConfirm();
  const toast = useToast();
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setChannels((await apiRequest<{ channels: ChannelRow[] }>("/api/channels")).channels ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load pages.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data on mount
    void load();
  }, [load]);

  function reset() {
    setForm(emptyForm);
    setEditingId(null);
    setError(null);
  }

  function startEdit(ch: ChannelRow) {
    setEditingId(ch.id);
    setForm({ platform: ch.platform, name: ch.name, handle: ch.handle ?? "", pageUrl: ch.pageUrl ?? "", notes: ch.notes ?? "" });
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/api/channels", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { id: editingId, ...form } : form),
      });
      toast.push({ kind: "success", title: editingId ? `Updated “${form.name}”` : `Added “${form.name}”`, body: editingId ? undefined : "You can now add its data on the Add data page." });
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove(ch: ChannelRow) {
    const ok = await confirm({
      title: `Remove “${ch.name}”?`,
      body: "This permanently deletes the page and all of its stored metrics and posts. This cannot be undone.",
      confirmLabel: "Remove page",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/channels?id=${encodeURIComponent(ch.id)}`, { method: "DELETE" });
      if (editingId === ch.id) reset();
      toast.push({ kind: "success", title: `Removed “${ch.name}”` });
      await load();
    } catch (e) {
      toast.push({ kind: "error", title: "Could not remove", body: e instanceof Error ? e.message : undefined });
    }
  }

  return (
    <SectionCard title="Pages" subtitle="The channels your data belongs to. Add a page here, then add its numbers or upload a file on the Add data page.">
      <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-line bg-sand-50 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-navy-900">{editingId ? "Edit page" : "Add a new page"}</h3>
          {editingId ? <button type="button" onClick={reset} className="text-xs font-medium text-muted hover:text-navy-900">Cancel edit</button> : null}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <label className="block text-sm"><span className="mb-1 block text-[11px] font-semibold text-muted uppercase">Platform</span>
            <select value={form.platform} disabled={Boolean(editingId)} onChange={(e) => setForm((f) => ({ ...f, platform: e.target.value }))} className={input}>
              {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
          <label className="block text-sm"><span className="mb-1 block text-[11px] font-semibold text-muted uppercase">Display name *</span>
            <input required maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={input} />
          </label>
          <label className="block text-sm"><span className="mb-1 block text-[11px] font-semibold text-muted uppercase">Handle</span>
            <input maxLength={80} value={form.handle} onChange={(e) => setForm((f) => ({ ...f, handle: e.target.value }))} className={input} />
          </label>
          <label className="block text-sm"><span className="mb-1 block text-[11px] font-semibold text-muted uppercase">Page URL</span>
            <input value={form.pageUrl} onChange={(e) => setForm((f) => ({ ...f, pageUrl: e.target.value }))} placeholder="https://…" className={input} />
          </label>
          <label className="block text-sm md:col-span-2"><span className="mb-1 block text-[11px] font-semibold text-muted uppercase">Notes</span>
            <input maxLength={2000} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={input} />
          </label>
        </div>
        {error ? <p role="alert" className="text-sm text-down">{error}</p> : null}
        <button type="submit" disabled={saving} className="rounded-full bg-navy-900 px-5 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 disabled:opacity-50">
          {saving ? "Saving…" : editingId ? "Save changes" : "Add page"}
        </button>
      </form>

      {loading ? <TableSkeleton rows={4} /> : channels.length === 0 ? (
        <EmptyState title="No pages yet" body="Add your first page above." />
      ) : (
        <div className="overflow-x-auto">
          <table className="stack-table w-full min-w-[520px] text-sm">
            <caption className="sr-only">Pages</caption>
            <thead className="table-head text-left">
              <tr>{["Page", "Platform", ""].map((h) => <th key={h} scope="col" className="px-3 py-3 text-[11px] font-semibold tracking-wide text-muted uppercase">{h}</th>)}</tr>
            </thead>
            <tbody>
              {channels.map((ch) => (
                <tr key={ch.id} className={clsx("border-t border-line/80", !ch.isActive && "opacity-60")}>
                  <td data-label="Page" className="px-3 py-3 font-medium">{ch.name}{ch.handle ? <span className="ml-2 text-xs text-muted">@{ch.handle}</span> : null}</td>
                  <td data-label="Platform" className="px-3 py-3"><PlatformBadge platform={ch.platform as never} /></td>
                  <td data-label="" className="px-3 py-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => startEdit(ch)} className="mr-3 text-xs font-medium text-teal-600 hover:underline">Edit</button>
                    <button type="button" onClick={() => void remove(ch)} className="text-xs font-medium text-down hover:underline">Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
