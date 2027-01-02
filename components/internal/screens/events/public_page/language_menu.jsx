"use client";

import { Languages } from "lucide-react";

// Lets a visitor read the page in another of the event's languages.
export function LanguageMenu({ languages, locale, onChoose }) {
  if (languages.length < 2) return null;
  return (
    <div className="relative z-20 flex justify-end px-4 pt-3 sm:px-6 lg:px-8">
      <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-card px-2.5 py-1.5 text-sm text-muted-foreground">
        <Languages className="h-4 w-4" aria-hidden />
        <span className="sr-only">Language</span>
        <select value={locale} onChange={(e) => onChoose(e.target.value)} className="bg-transparent text-sm text-foreground outline-none [&>option]:bg-background">
          {languages.map((l) => <option key={l.locale} value={l.locale}>{l.native}</option>)}
        </select>
      </label>
    </div>
  );
}
