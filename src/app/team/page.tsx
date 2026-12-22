"use client";

import { AppShell } from "@/components/layout/app-shell";
import { AdminGate } from "@/components/auth/admin-access";
import { AccessManager } from "@/components/team/access-manager";

export default function AccessPage() {
  return (
    <AppShell title="Access" subtitle="Change the passwords and see recent activity" hideRange>
      <AdminGate><AccessManager /></AdminGate>
    </AppShell>
  );
}
