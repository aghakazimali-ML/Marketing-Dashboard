"use client";

import { AppShell } from "@/components/layout/app-shell";
import { useAuth } from "@/components/providers/auth-provider";
import { SectionCard } from "@/components/ui/section-card";
import { WorkspaceSettings } from "@/components/settings/workspace-settings";

export default function SettingsPage() {
  return (
    <AppShell title="Settings" subtitle="Scheduled email reports and API access" hideRange>
      <SettingsContent />
    </AppShell>
  );
}

function SettingsContent() {
  const user = useAuth();
  if (user?.role === "ADMIN") return <WorkspaceSettings />;
  if (!user) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <SectionCard title="Administrators only">
      <p className="text-sm text-muted">Ask an administrator to change these settings.</p>
    </SectionCard>
  );
}
