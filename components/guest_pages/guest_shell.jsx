import React from "react";
import { Logo } from "@geiger/ui";

// The frame around the small pages guests reach from a message: unsubscribe, invite replies, polls and surveys.
export function GuestShell({ organizer, children }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background px-4 py-10 text-foreground">
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center">
        {organizer ? <p className="mb-3 text-sm font-medium text-text-secondary">{organizer}</p> : null}
        <div className="rounded-xl border border-border bg-surface-subtle p-6 sm:p-8">{children}</div>
      </main>
      <footer className="mx-auto mt-8 flex items-center gap-2 text-xs text-text-tertiary">
        <Logo size={14} /> Geiger Events
      </footer>
    </div>
  );
}

export function GuestNotice({ title, children }) {
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
      {children ? <div className="text-sm leading-relaxed text-text-secondary">{children}</div> : null}
    </div>
  );
}
