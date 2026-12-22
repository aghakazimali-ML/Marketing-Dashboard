"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { AuditLog } from "@/components/team/audit-log";
import { useToast } from "@/components/providers/toast-provider";
import { TextField, primaryButton } from "@/components/ui/auth-card";
import { SectionCard } from "@/components/ui/section-card";
import { apiRequest } from "@/lib/client/api";

type Role = "ADMIN" | "ANALYST";
type Changed = Record<Role, string | null>;

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 20 random characters without look-alikes (about 115 bits). */
function generatePassword() {
  const out: string[] = [];
  while (out.length < 20) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      // Rejecting the uneven tail keeps every character equally likely.
      if (b < 256 - (256 % ALPHABET.length) && out.length < 20) out.push(ALPHABET[b % ALPHABET.length]);
    }
  }
  return (out.join("").match(/.{5}/g) ?? []).join("-");
}

function PasswordCard({ role, title, subtitle, changedAt, loaded, onSaved }: { role: Role; title: string; subtitle: string; changedAt: string | null; loaded: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [adminPassword, setAdminPassword] = useState("");
  const [next, setNext] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, adminPassword, newPassword: next }),
      });
      setAdminPassword("");
      setNext("");
      setVisible(false);
      toast.push({ kind: "success", title: `${title} saved`, body: "Anyone using the old password has been signed out." });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard title={title} subtitle={subtitle}>
      {loaded ? <p className={`text-sm ${changedAt ? "text-muted" : "text-warn"}`}>{changedAt ? `Last changed ${format(new Date(changedAt), "MMM d, yyyy")}` : "Not set yet. Until you set it, only admins can sign in."}</p> : null}
      <form onSubmit={submit}>
        <TextField label={`New ${title.toLowerCase()}`} type={visible ? "text" : "password"} required minLength={12} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" hint="At least 12 characters. Save it somewhere safe; it cannot be shown again." />
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => { setNext(generatePassword()); setVisible(true); }} className="rounded-full border border-line px-4 py-2 text-xs font-medium hover:bg-sand-100">Generate</button>
          <button type="button" aria-pressed={visible} onClick={() => setVisible((v) => !v)} className="rounded-full border border-line px-4 py-2 text-xs font-medium hover:bg-sand-100">{visible ? "Hide" : "Show"}</button>
        </div>
        <TextField label="Current admin password" type="password" required maxLength={128} value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} autoComplete="current-password" />
        {error ? <p role="alert" className="mt-3 text-sm text-down">{error}</p> : null}
        <button type="submit" disabled={saving} className={primaryButton}>{saving ? "Saving…" : `Save ${title.toLowerCase()}`}</button>
      </form>
    </SectionCard>
  );
}

/** The two shared passwords and the activity log (admins only). */
export function AccessManager() {
  const [changed, setChanged] = useState<Changed | null>(null);
  const load = useCallback(() => {
    apiRequest<Changed>("/api/auth/password").then(setChanged).catch(() => undefined);
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-6">
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PasswordCard role="ANALYST" title="Team password" subtitle="Share this with colleagues. It opens the dashboard for viewing only." changedAt={changed?.ANALYST ?? null} loaded={Boolean(changed)} onSaved={load} />
        <PasswordCard role="ADMIN" title="Admin password" subtitle="Keep this to a few people. It allows adding, changing and removing." changedAt={changed?.ADMIN ?? null} loaded={Boolean(changed)} onSaved={load} />
      </div>
      <AuditLog />
    </div>
  );
}
