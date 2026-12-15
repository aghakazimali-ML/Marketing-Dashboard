import Link from "next/link";

export const LEGAL_LINKS = [{ href: "/privacy", label: "Privacy Policy" }];

/** Compact footer link used on the sign-in pages. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={`flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted ${className}`}>
      {LEGAL_LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="hover:text-teal-700 hover:underline">{l.label}</Link>
      ))}
    </nav>
  );
}
