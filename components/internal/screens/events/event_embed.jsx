"use client";

import React from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { embedDocument, embedLook, embedSnippet } from "@/lib/events/embed";
import { publicEventUrl } from "@/lib/events/public_url";
import { useEventConfig } from "@/lib/events/use-event-config";

export function EmbeddableWidgetSection({ event }) {
  const [saved, , save] = useEventConfig(event, "embed", {});
  const { type, theme } = embedLook({ embed: saved });
  const set = (patch) => save({ ...saved, type, theme, ...patch });
  const url = publicEventUrl(event?.id || "");
  const code = embedSnippet({ id: event?.id || "", name: event?.name, url, scriptUrl: publicEventUrl("embed.js") });
  const copy = () => navigator.clipboard.writeText(code).then(() => toast.success("Copied."), () => toast.error("Couldn't copy."));
  const hidden = !event?.status || event.status === "Draft" ? "It shows on your website once you publish the event." : event.visibility === "Private" || event.access?.password ? "This event is private or has a password, so the widget only says \"Private event\"." : "";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
      <SectionCard title="Look" description="Changes here also update the widget where you've already pasted it, within a few minutes.">
        <div className="grid gap-4">
          <Field label="Widget type">
            <Select value={type} onValueChange={(v) => set({ type: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="card">Event card</SelectItem>
                <SelectItem value="button">Button only</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Theme">
            <Select value={theme} onValueChange={(v) => set({ theme: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </SectionCard>

      <div className="min-w-0 space-y-6">
        <SectionCard title="Preview" description="Date, price and availability stay up to date by themselves.">
          <div className="flex justify-center rounded-xl border border-dashed border-border bg-background p-6">
            <iframe
              title="Widget preview"
              sandbox="allow-popups"
              srcDoc={embedDocument({ ...event, status: event?.status === "Draft" ? "On sale" : event?.status }, { type, theme, url })}
              style={{ colorScheme: "light" }}
              className={type === "button" ? "h-14 w-40 border-0" : "h-[350px] w-full max-w-[366px] border-0"}
            />
          </div>
        </SectionCard>

        <SectionCard title="Code for your website" description="Paste this where the widget should appear. The button opens the event page, where guests book.">
          <div className="relative">
            <pre className="overflow-x-auto rounded-lg border border-border bg-background p-4 pr-12 text-xs leading-relaxed text-muted-foreground"><code>{code}</code></pre>
            <Button variant="ghost" size="icon-sm" aria-label="Copy code" onClick={copy} className="absolute right-2 top-2 text-text-secondary hover:text-foreground">
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          {hidden ? <p className="mt-3 text-sm text-text-secondary">{hidden}</p> : null}
        </SectionCard>
      </div>
    </div>
  );
}
