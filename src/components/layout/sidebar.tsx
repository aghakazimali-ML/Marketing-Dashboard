"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import {
  LayoutDashboard,
  Briefcase,
  Trophy,
  Users,
  Camera,
  Video,
  Globe,
  Images,
  FileBarChart,
  Layers,
  ShieldCheck,
  BrainCircuit,
  Settings,
  PenLine,
  Search,
  Menu,
  X,
  Palette,
  LogOut,
  LockKeyhole,
} from "lucide-react";
import { useAuth, useSession } from "@/components/providers/auth-provider";
import { useDateRange } from "@/components/providers/date-range-provider";
import { SidebarUser } from "@/components/layout/user-menu";
import { DASHBOARD_NAME } from "@/lib/brand";
import { BrandLogo } from "@/components/ui/brand-logo";

const NAV: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** Shown with a lock to viewers; the page asks for the admin password. */
  adminOnly?: boolean;
  /** Links that should not carry the date range. */
  noRange?: boolean;
}[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/linkedin", label: "LinkedIn", icon: Briefcase },
  { href: "/linkedin/battleboard", label: "Battleboard", icon: Trophy },
  { href: "/facebook", label: "Facebook", icon: Users },
  { href: "/instagram", label: "Instagram", icon: Camera },
  { href: "/youtube", label: "YouTube", icon: Video },
  { href: "/website", label: "Website", icon: Globe },
  { href: "/search-console", label: "Search Console", icon: Search },
  { href: "/insights", label: "AI Insights", icon: BrainCircuit },
  { href: "/posts", label: "Posts", icon: Images },
  { href: "/reports", label: "Reports", icon: FileBarChart },
  { href: "/data", label: "Add data", icon: PenLine, adminOnly: true, noRange: true },
  { href: "/sync", label: "Pages", icon: Layers, adminOnly: true, noRange: true },
  { href: "/team", label: "Access", icon: ShieldCheck, adminOnly: true, noRange: true },
  { href: "/settings", label: "Settings", icon: Settings, adminOnly: true, noRange: true },
];

const isActiveFor = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : href === "/linkedin" ? pathname === "/linkedin" : pathname === href || pathname.startsWith(`${href}/`);

const BOTTOM = ["/", "/linkedin", "/youtube", "/website"];

/** Phones and small tablets: a slim top bar, a fixed bottom tab bar for the main pages, and a menu with everything else. */
function MobileNav() {
  const pathname = usePathname();
  const user = useAuth();
  const { signOut } = useSession();
  const { search } = useDateRange();
  // Open only for the page it was opened on, so choosing a link closes the menu.
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = useCallback((v: boolean) => setOpenPath(v ? pathname : null), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, setOpen]);
  const items = NAV;
  const href = (item: (typeof NAV)[number]) => `${item.href}${item.noRange ? "" : search}`;
  const bottom = BOTTOM.map((h) => items.find((i) => i.href === h)).filter((i): i is (typeof NAV)[number] => Boolean(i));
  const inBottom = bottom.some((i) => isActiveFor(pathname, i.href));

  return (
    <div className="lg:hidden">
      <div className="app-sidebar flex items-center justify-between gap-3 border-r-0 border-b border-[var(--line)] px-4 py-2">
        <Link href={`/${search}`} aria-label={`${DASHBOARD_NAME} overview`}>
          <BrandLogo priority placement="dashboard" className="w-14 rounded-xl p-1" />
        </Link>
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="flex size-11 items-center justify-center rounded-full border border-line bg-card text-navy-900">
          <Menu size={20} aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Main" className="app-sidebar fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-r-0 border-[var(--line)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        {bottom.map((item) => {
          const Icon = item.icon;
          const active = isActiveFor(pathname, item.href);
          return (
            <Link key={item.href} href={href(item)} aria-current={active ? "page" : undefined} className={clsx("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "text-teal-600" : "text-muted")}>
              <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
        <button type="button" onClick={() => setOpen(true)} className={clsx("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", !inBottom ? "text-teal-600" : "text-muted")}>
          <Menu size={20} aria-hidden="true" />
          More
        </button>
      </nav>

      {open ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="app-sidebar absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] flex-col overflow-y-auto border-l border-[var(--line)] shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3">
              <p className="text-sm font-semibold text-navy-900">{DASHBOARD_NAME}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="flex size-11 items-center justify-center rounded-full border border-line bg-card text-navy-900">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <ul className="flex-1 space-y-1 px-3 pb-4">
              {items.map((item) => {
                const Icon = item.icon;
                const active = isActiveFor(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link href={href(item)} aria-current={active ? "page" : undefined} className={clsx("flex min-h-12 items-center gap-3 rounded-2xl px-4 text-base font-medium", active ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text,#fff)]" : "text-navy-900 hover:bg-[var(--nav-hover)]")}>
                      <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                      {item.label}
                      {item.adminOnly && user?.role === "ANALYST" ? <><LockKeyhole size={15} aria-hidden="true" className="ml-auto opacity-60" /><span className="sr-only">(admin password needed)</span></> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="flex gap-2 border-t border-[var(--line)] p-4">
              <Link href="/account" className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line bg-card text-sm font-medium text-navy-900"><Palette size={16} aria-hidden="true" /> Appearance</Link>
              <button type="button" onClick={() => void signOut()} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line bg-card text-sm font-medium text-navy-900"><LogOut size={16} aria-hidden="true" /> Sign out</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const user = useAuth();
  const { search } = useDateRange();

  return (
    <>
      <MobileNav />
    <aside className="app-sidebar hidden w-64 shrink-0 flex-col lg:sticky lg:top-0 lg:flex lg:h-screen" aria-label="Primary">
      <div className="px-4 pt-5 pb-2">
        <Link href={`/${search}`} aria-label={`${DASHBOARD_NAME} overview`} className="block">
          <BrandLogo priority placement="dashboard" className="w-full p-3" />
        </Link>
      </div>
      <nav className="relative flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        {NAV.map((item) => {
          const isActive = isActiveFor(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={`${item.href}${item.noRange ? "" : search}`}
              aria-current={isActive ? "page" : undefined}
              className={clsx(
                "flex shrink-0 items-center gap-3 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-medium transition-colors",
                isActive ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text,#fff)] shadow-sm" : "text-muted hover:bg-[var(--nav-hover)] hover:text-navy-900"
              )}
            >
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              {item.label}
              {item.adminOnly && user?.role === "ANALYST" ? <><LockKeyhole size={13} aria-hidden="true" className="ml-auto opacity-60" /><span className="sr-only">(admin password needed)</span></> : null}
            </Link>
          );
        })}
      </nav>
      <SidebarUser />
    </aside>
    </>
  );
}
