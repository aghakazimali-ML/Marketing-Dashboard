"use client";

import { AppShell } from "@/components/layout/app-shell";
import { AdminGate } from "@/components/auth/admin-access";
import { WorkspaceSettings } from "@/components/settings/workspace-settings";

export default function SettingsPage() {
  return (
    <AppShell title="Settings" subtitle="Scheduled email reports and API access" hideRange>
      <AdminGate><WorkspaceSettings /></AdminGate>
    </AppShell>
  );
}
