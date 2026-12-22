"use client";

import { AppShell } from "@/components/layout/app-shell";
import { AdminGate } from "@/components/auth/admin-access";
import { PagesManager } from "@/components/sync/pages-manager";

export default function PagesPage() {
  return (
    <AppShell title="Pages" subtitle="The channels your data belongs to" hideRange>
      <AdminGate><PagesManager /></AdminGate>
    </AppShell>
  );
}
