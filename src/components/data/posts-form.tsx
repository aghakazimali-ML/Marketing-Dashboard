"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/client/api";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SectionCard } from "@/components/ui/section-card";
import { POST_METRIC_FIELDS, POST_TYPES } from "@/lib/manual/fields";
import { ChannelSelect, ghostBtn, inputClass, labelClass, NumberGrid, Notice, platformName, primaryBtn, TextField, defaultDay, fmtNum, toInputs, type Channel } from "./common";

type Post = { id: string; channelId: string; channelName: string; platform: string; title: string; permalink: string | null; postType: string | null; publishedAt: string; metrics: Record<string, number | null> };

export function PostsForm({ channels }: { channels: Channel[] }) {
  const list = channels.filter((c) => c.platform !== "WEBSITE");
  const [channelId, setChannelId] = useState(list[0]?.id ?? "");
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [published, setPublished] = useState(defaultDay());
  const [postType, setPostType] = useState("post");
  const [values, setValues] = useState<Record<string, string>>(() => toInputs(POST_METRIC_FIELDS, null));
  const [posts, setPosts] = useState<Post[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setPosts((await apiRequest<{ posts: Post[] }>("/api/manual/posts")).posts);
    } catch {
      setPosts([]);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data on mount
    void load();
  }, [load]);

  if (list.length === 0) return <Notice>Add a channel under Pages & Fetch first, or use Import CSV with “create missing channels”.</Notice>;

  function reset() {
    setEditing(null);
    setTitle("");
    setUrl("");
    setPostType("post");
    setValues(toInputs(POST_METRIC_FIELDS, null));
    setError(null);
  }

  function edit(p: Post) {
    setEditing(p.id);
    setChannelId(p.channelId);
    setTitle(p.title);
    setUrl(p.permalink ?? "");
    setPublished(p.publishedAt.slice(0, 10));
    setPostType(p.postType ?? "post");
    setValues(toInputs(POST_METRIC_FIELDS, p.metrics));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/manual/posts", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({ id: editing ?? undefined, channelId, title, permalink: url.trim() || null, publishedAt: published, postType, metrics: Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== "")) }),
      });
      toast.push({ kind: "success", title: editing ? "Post updated" : "Post added" });
      reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Post) {
    if (!(await confirm({ title: "Delete this post?", body: p.title, confirmLabel: "Delete", danger: true }))) return;
    try {
      await apiRequest(`/api/manual/posts?id=${p.id}`, { method: "DELETE" });
      if (editing === p.id) reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
    }
  }

  return (
    <div className="space-y-5">
      <SectionCard title={editing ? "Edit post" : "Add a post"} subtitle="Posts you enter appear on the Posts page next to fetched ones.">
        <div className="grid gap-3 sm:grid-cols-2">
          <ChannelSelect channels={list} value={channelId} onChange={setChannelId} />
          <TextField label="Published on" type="date" value={published} onChange={setPublished} />
          <TextField label="Title or caption" value={title} onChange={setTitle} required />
          <TextField label="Link (optional)" value={url} onChange={setUrl} placeholder="https://" />
          <div>
            <label htmlFor="post-type" className={labelClass}>Type</label>
            <select id="post-type" value={postType} onChange={(e) => setPostType(e.target.value)} className={inputClass}>
              {POST_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
            </select>
          </div>
        </div>
        <div className="mt-4"><NumberGrid fields={POST_METRIC_FIELDS} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} /></div>
        {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy || !title.trim()} onClick={save}>{busy ? "Saving…" : editing ? "Save changes" : "Add post"}</button>
          {editing ? <button type="button" className={ghostBtn} onClick={reset}>Cancel</button> : null}
        </div>
      </SectionCard>

      <SectionCard title="Posts you entered" subtitle="Fetched posts are managed by the fetch and not listed here.">
        {posts.length === 0 ? <p className="text-sm text-muted">No manual posts yet.</p> : (
          <ul className="divide-y divide-line">
            {posts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{p.title}</p>
                  <p className="text-xs text-muted">{platformName(p.platform)} · {p.channelName} · {p.publishedAt.slice(0, 10)} · {fmtNum(p.metrics.impressions ?? p.metrics.views)} reach</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={ghostBtn} onClick={() => edit(p)}>Edit</button>
                  <button type="button" className={ghostBtn} onClick={() => remove(p)}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
