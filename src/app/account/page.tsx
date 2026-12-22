"use client";

import { AppShell } from "@/components/layout/app-shell";
import { SectionCard } from "@/components/ui/section-card";
import { ACCENTS, useTheme, type Theme } from "@/components/providers/theme-provider";

export default function AppearancePage() {
  return (
    <AppShell title="Appearance" subtitle="Colours for this browser" hideRange>
      <AppearanceContent />
    </AppShell>
  );
}

function AppearanceContent() {
  const { theme, setTheme, accent, setAccent } = useTheme();

  return (
    <div className="max-w-2xl">
      <SectionCard title="Colours" subtitle="Applies to this browser only.">
        <fieldset>
          <legend className="text-xs font-medium text-muted">Accent colour</legend>
          <div className="mt-3 flex flex-wrap gap-3">
            {ACCENTS.map((a) => (
              <label key={a.value} className="cursor-pointer">
                <input type="radio" name="accent" className="peer sr-only" checked={accent === a.value} onChange={() => setAccent(a.value)} />
                <span className="flex items-center gap-2 rounded-full border-2 border-line px-4 py-2 text-sm font-medium transition-colors peer-checked:border-teal-500 peer-checked:bg-accent-tint peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)]">
                  <span aria-hidden="true" className="size-4 rounded-full" style={{ background: a.swatch }} />
                  {a.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-6">
          <legend className="text-xs font-medium text-muted">Theme</legend>
          <div className="mt-3 inline-flex gap-1 rounded-full border border-line bg-sand-50 p-1">
            {(["system", "light", "dark"] as Theme[]).map((t) => (
              <label key={t} className="cursor-pointer">
                <input type="radio" name="theme" className="peer sr-only" checked={theme === t} onChange={() => setTheme(t)} />
                <span className="block rounded-full px-5 py-2 text-sm font-medium text-muted capitalize transition-colors peer-checked:bg-[var(--nav-active-bg)] peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)]">{t}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </SectionCard>
    </div>
  );
}
