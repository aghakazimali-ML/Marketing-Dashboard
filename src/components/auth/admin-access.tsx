"use client";

import { FormEvent, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { ADMIN_ASKED_KEY, useSession } from "@/components/providers/auth-provider";
import { TextField, primaryButton } from "@/components/ui/auth-card";
import { SectionCard } from "@/components/ui/section-card";
import { apiRequest } from "@/lib/client/api";

/** Pages where something can be added, changed or removed. Viewers are asked for the admin password there. */
const ADMIN_PATHS = ["/data", "/sync", "/team", "/settings"];

function wasAsked() {
  try {
    return sessionStorage.getItem(ADMIN_ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberAsked() {
  try {
    sessionStorage.setItem(ADMIN_ASKED_KEY, "1");
  } catch {
    /* storage unavailable: the question is simply asked again */
  }
}

function AdminPasswordForm({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const { becomeAdmin } = useSession();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    setError(null);
    try {
      await apiRequest("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, admin: true }),
        redirectOn401: false,
      });
      rememberAsked();
      onDone?.();
      becomeAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check the password.");
      setChecking(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <TextField label="Admin password" type="password" required maxLength={128} autoFocus={autoFocus} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      {error ? <p role="alert" className="mt-3 text-sm text-down">{error}</p> : null}
      <button type="submit" disabled={checking} className={primaryButton}>{checking ? "Checking…" : "Continue as admin"}</button>
    </form>
  );
}

/** Shows its children to admins only; everyone else gets the admin password form. The API enforces the same rule. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { user } = useSession();
  if (!user) return <p className="text-sm text-muted">Loading…</p>;
  if (user.role === "ADMIN") return children;
  return (
    <div className="max-w-md">
      <SectionCard title="Admin password needed" subtitle="Only admins can add, change or remove things here." action={<LockKeyhole size={18} aria-hidden="true" className="text-muted" />}>
        <AdminPasswordForm />
      </SectionCard>
    </div>
  );
}

/** Asked once per browser tab when someone opens the dashboard with the team password. */
export function AdminQuestion() {
  const { user } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<"ask" | "password">("ask");
  const isViewer = user?.role === "ANALYST";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isViewer && dialog && !dialog.open && !wasAsked()) dialog.showModal();
  }, [isViewer]);

  function close() {
    rememberAsked();
    dialogRef.current?.close();
  }

  function viewOnly() {
    close();
    if (ADMIN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) router.push("/");
  }

  if (!isViewer) return null;
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="admin-question"
      onCancel={(e) => {
        e.preventDefault();
        viewOnly();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/50"
    >
      <div className="p-6">
        <h2 id="admin-question" className="text-xl text-navy-900">Are you an admin?</h2>
        {step === "ask" ? (
          <>
            <p className="mt-2 text-sm text-muted">Admins can add and remove data and pages. Everyone else can view the analytics.</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => setStep("password")} className="min-h-11 rounded-full border border-line px-4 py-2 text-sm font-semibold hover:bg-sand-100">Yes, I’m an admin</button>
              <button type="button" autoFocus onClick={viewOnly} className="min-h-11 rounded-full bg-teal-600 px-4 py-2 text-sm font-semibold text-on-accent hover:bg-teal-500">No, show analytics</button>
            </div>
          </>
        ) : (
          <>
            <AdminPasswordForm autoFocus onDone={close} />
            <button type="button" onClick={viewOnly} className="mt-3 min-h-11 w-full rounded-full text-sm font-medium text-muted hover:text-ink">I’m not an admin, show analytics</button>
          </>
        )}
      </div>
    </dialog>
  );
}
