"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

export type AuthUser = { role: "ADMIN" | "ANALYST" };

/** sessionStorage flag: this tab has already answered "Are you an admin?". */
export const ADMIN_ASKED_KEY = "admin-asked";

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  signOut: () => Promise<void>;
  /** Call after the server accepted the admin password, so the page unlocks without a reload. */
  becomeAdmin: () => void;
};

const AuthContext = createContext<AuthContextValue>({ user: null, loading: true, signOut: async () => undefined, becomeAdmin: () => undefined });

const PUBLIC_PREFIXES = ["/login", "/setup"];
const REFRESH_EVERY_MS = 10 * 60_000;

export function AuthProvider({ children, initialUser = null }: { children: ReactNode; initialUser?: AuthUser | null }) {
  const pathname = usePathname();
  const isPublic = PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // initialUser comes from the server (root layout), so SSR and the first client render show the same sidebar.
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [loading, setLoading] = useState(!isPublic && !initialUser);

  useEffect(() => {
    if (isPublic) return;
    let cancelled = false;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data && (data.role === "ADMIN" || data.role === "ANALYST")) setUser({ role: data.role });
        else setUser(null);
      })
      .catch(() => !cancelled && setUser(null))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [isPublic, pathname === "/login"]); // eslint-disable-line react-hooks/exhaustive-deps

  // Silent sliding refresh while the tab is in use, so active people are not signed out hourly.
  useEffect(() => {
    if (!user) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void fetch("/api/auth/refresh", { method: "POST" }).catch(() => undefined);
    };
    const timer = setInterval(refresh, REFRESH_EVERY_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [user]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    try {
      sessionStorage.removeItem(ADMIN_ASKED_KEY);
    } catch {
      /* ignore */
    }
    // Full navigation on purpose: it discards all in-memory client state of the previous session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login?reason=signed_out";
  }, []);

  const becomeAdmin = useCallback(() => setUser({ role: "ADMIN" }), []);

  const value = useMemo(() => ({ user, loading, signOut, becomeAdmin }), [user, loading, signOut, becomeAdmin]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The signed-in user, or null while loading / signed out. */
export function useAuth() {
  return useContext(AuthContext).user;
}

export function useSession() {
  return useContext(AuthContext);
}
