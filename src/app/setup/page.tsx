"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { AuthCard, TextField, primaryButton } from "@/components/ui/auth-card";
import { apiRequest } from "@/lib/client/api";

export default function SetupPage() {
  const [status, setStatus] = useState<{ setupComplete: boolean; setupTokenConfigured: boolean } | null>(null);
  const [setupToken, setSetupToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest<{ setupComplete: boolean; setupTokenConfigured: boolean }>("/api/auth/setup").then(setStatus).catch((e) => setError(e instanceof Error ? e.message : "Setup status is unavailable."));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("The passwords do not match.");
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ setupToken, password }) });
      // Full navigation on purpose: the root layout then renders with the new session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/team");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed.");
      setSaving(false);
    }
  }

  return (
    <AuthCard title="Set up access" subtitle="Choose the admin password. You can set the team password next.">
      {status?.setupComplete ? (
        <p className="mt-6 text-sm text-muted">Setup is already complete. <Link href="/login" className="font-medium text-teal-700 underline">Sign in</Link></p>
      ) : status && !status.setupTokenConfigured ? (
        <p className="mt-6 text-sm text-muted">Setup is locked. Set <code>SETUP_TOKEN</code> in the server environment and restart, or run <code>npm run set-password -- admin</code>.</p>
      ) : status ? (
        <form onSubmit={submit} className="mt-2">
          <TextField label="Setup token" type="password" required value={setupToken} onChange={(e) => setSetupToken(e.target.value)} autoComplete="off" hint="The SETUP_TOKEN value from your server configuration." />
          <TextField label="Admin password" type="password" required minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" hint="At least 12 characters." />
          <TextField label="Confirm admin password" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? "Saving…" : "Save and continue"}</button>
        </form>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-down">{error}</p> : null}
    </AuthCard>
  );
}
