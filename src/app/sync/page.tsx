"use client";

import { AppShell } from "@/components/layout/app-shell";
import { SectionCard } from "@/components/ui/section-card";
import { PagesManager } from "@/components/sync/pages-manager";
import { useAuth } from "@/components/providers/auth-provider";

export default function PagesPage() {
  return (
    <AppShell title="Pages" subtitle="The channels your data belongs to" hideRange>
      <PagesContent />
    </AppShell>
  );
}

function PagesContent() {
  const user = useAuth();
  if (user?.role !== "ADMIN") {
    return <SectionCard title="Administrator access required"><p className="text-sm text-muted">Only administrators can add or change pages.</p></SectionCard>;
  }
  return <PagesManager />;
}
