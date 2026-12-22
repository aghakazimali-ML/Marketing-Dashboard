"use client";

import { useState } from "react";
import clsx from "clsx";
import { AppShell } from "@/components/layout/app-shell";
import { useAuth } from "@/components/providers/auth-provider";
import { SectionCard } from "@/components/ui/section-card";
import { Notice, useChannels } from "@/components/data/common";
import { DailyForm } from "@/components/data/daily-form";
import { PostsForm } from "@/components/data/posts-form";
import { YoutubeUpload } from "@/components/data/youtube-upload";
import { FacebookUpload } from "@/components/data/facebook-upload";
import { LinkedInUpload } from "@/components/data/linkedin-upload";
import { AnalyticsUpload } from "@/components/data/analytics-upload";
import { SearchConsoleUpload } from "@/components/data/search-console-upload";
import { ImportCsv } from "@/components/data/import-csv";

const TABS = [
  { id: "social", label: "Social metrics" },
  { id: "website", label: "Website" },
  { id: "posts", label: "Posts" },
  { id: "linkedin", label: "LinkedIn files" },
  { id: "facebook", label: "Facebook files" },
  { id: "instagram", label: "Instagram files" },
  { id: "youtube", label: "YouTube files" },
  { id: "analytics", label: "Google Analytics" },
  { id: "search", label: "Search Console" },
  { id: "import", label: "Import CSV" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function DataPage() {
  return (
    <AppShell title="Add data" subtitle="Enter numbers by hand or upload files. New data is added to what you already have" hideRange>
      <DataContent />
    </AppShell>
  );
}

function DataContent() {
  const user = useAuth();
  const { channels, error, reload } = useChannels();
  const [tab, setTab] = useState<Tab>("social");

  if (!user) return <p className="text-sm text-muted">Loading access…</p>;
  if (user.role !== "ADMIN") {
    return <SectionCard title="Administrator access required"><p className="text-sm text-muted">Only administrators can add or change data.</p></SectionCard>;
  }

  return (
    <div className="space-y-5">
      <Notice>New data is <strong>added to</strong> what is already stored; nothing is removed. Days you type in are marked <strong>Manual</strong> and are never overwritten by an uploaded file.</Notice>
      <div role="tablist" aria-label="Kind of data" className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-card p-1 sm:inline-flex">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={clsx("shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium", tab === t.id ? "bg-teal-600 text-on-accent" : "text-muted hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {tab === "import" ? <ImportCsv /> : !channels ? <p className="text-sm text-muted">Loading channels…</p> : tab === "posts" ? <PostsForm channels={channels} /> : tab === "linkedin" ? <LinkedInUpload onImported={reload} /> : tab === "facebook" ? <FacebookUpload channels={channels} onImported={reload} /> : tab === "instagram" ? <FacebookUpload key="ig" platform="INSTAGRAM" channels={channels} onImported={reload} /> : tab === "youtube" ? <YoutubeUpload channels={channels} onImported={reload} /> : tab === "analytics" ? <AnalyticsUpload channels={channels} onImported={reload} /> : tab === "search" ? <SearchConsoleUpload channels={channels} onImported={reload} /> : <DailyForm key={tab} kind={tab} channels={channels} />}
    </div>
  );
}
