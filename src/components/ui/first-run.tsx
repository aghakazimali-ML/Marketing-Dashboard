import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { SectionCard } from "@/components/ui/section-card";

type Step = { label: string; done: boolean; href?: string; hint: string };

/** Overview checklist shown until at least one page exists and data has been added. */
export function FirstRunChecklist({ hasChannels, hasData, isAdmin }: { hasChannels: boolean; hasData: boolean; isAdmin: boolean }) {
  const steps: Step[] = [
    { label: "Add your pages", done: hasChannels, href: "/sync", hint: "Add each LinkedIn page, Facebook page, Instagram account, YouTube channel and website on the Pages screen." },
    { label: "Add your data", done: hasData, href: "/data", hint: "Type in daily, weekly or monthly numbers, or upload a CSV or platform file. New data is added to what is already stored." },
    { label: "Set the team password", done: false, href: "/team", hint: "Share it with colleagues so they can view the dashboard and reports (optional)." },
  ];
  return (
    <SectionCard title="Get started" subtitle={isAdmin ? "Three quick steps to a working dashboard" : "An administrator needs to add data before it appears here"}>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={s.label} className="flex gap-3">
            {s.done ? (
              <CheckCircle2 size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-up" />
            ) : (
              <Circle size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
            )}
            <div>
              <p className="text-sm font-semibold text-navy-900">
                {i + 1}. {s.href && isAdmin && !s.done ? <Link href={s.href} className="text-teal-600 underline-offset-2 hover:underline">{s.label}</Link> : s.label}
                <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
              </p>
              <p className="text-xs text-muted">{s.hint}</p>
            </div>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}
