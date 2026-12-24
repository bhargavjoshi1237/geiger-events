import React from "react";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@geiger/ui";

// The frame around an event's wider public pages: agenda, expo, call for papers and the pages speakers and partners get a link to.
export function PublicShell({ event, title, intro, notice, actions, children }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {notice ? <p className="border-b border-border bg-surface-subtle px-4 py-2 text-center text-xs text-text-secondary">{notice}</p> : null}
      <header className="border-b border-border">
        <div className="mx-auto w-full max-w-4xl space-y-3 px-4 py-6 sm:px-6 sm:py-8">
          {event?.href ? (
            <a href={event.href} className="inline-flex items-center gap-1.5 text-sm text-text-secondary transition-colors hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> {event.name || "Event"}
            </a>
          ) : event?.name ? <p className="text-sm text-text-secondary">{event.name}</p> : null}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
              {intro || event?.when || event?.where ? <p className="text-sm text-text-secondary">{intro || [event.when, event.where].filter(Boolean).join(" · ")}</p> : null}
            </div>
            {actions}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      <footer className="mx-auto flex w-full max-w-4xl items-center gap-2 px-4 py-8 text-xs text-text-tertiary sm:px-6">
        <Logo size={14} /> Geiger Events
      </footer>
    </div>
  );
}
