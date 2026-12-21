"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
  RefreshCw,
  ShieldCheck,
  BrainCircuit,
  Settings,
  PenLine,
  Search,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useDateRange } from "@/components/providers/date-range-provider";
import { SidebarUser } from "@/components/layout/user-menu";
import { DASHBOARD_NAME } from "@/lib/brand";
import { BrandLogo } from "@/components/ui/brand-logo";

const NAV: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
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
  { href: "/sync", label: "Pages & Fetch", icon: RefreshCw, noRange: true },
  { href: "/team", label: "Team & Access", icon: ShieldCheck, adminOnly: true, noRange: true },
  { href: "/settings", label: "Settings", icon: Settings, adminOnly: true, noRange: true },
];

export function Sidebar() {
  const pathname = usePathname();
  const user = useAuth();
  const { search } = useDateRange();

  return (
    <aside className="app-sidebar flex w-64 shrink-0 flex-col max-lg:w-full lg:sticky lg:top-0 lg:h-screen" aria-label="Primary">
      <div className="px-4 pt-5 pb-2 max-lg:px-4 max-lg:py-3">
        <Link href={`/${search}`} aria-label={`${DASHBOARD_NAME} overview`} className="block">
          <BrandLogo priority className="w-full p-3 max-lg:w-24 max-lg:rounded-2xl max-lg:p-1.5" />
        </Link>
      </div>
      <nav className="relative flex-1 space-y-0.5 overflow-y-auto px-3 py-4 max-lg:flex max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:overflow-y-hidden max-lg:space-y-0 max-lg:py-2">
        {NAV.filter((item) => !item.adminOnly || user?.role === "ADMIN").map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : item.href === "/linkedin"
                ? pathname === "/linkedin"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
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
            </Link>
          );
        })}
      </nav>
      <SidebarUser />
    </aside>
  );
}
