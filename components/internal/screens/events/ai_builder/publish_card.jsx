"use client";

import React from "react";
import { Circle, CircleCheck } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { publishList } from "@/lib/ai_builder/publish_list";
import { cn } from "@/lib/utils";
import { CARD, QuietButton } from "./parts";

// What the page has and still lacks, read from the event as it is now, with the way to publish it.
export function PublishCard({ event, onEdit, onPublish }) {
  if (event.status !== "Draft") return <p className={cn(CARD, "p-3 text-[13px] leading-5 text-foreground")}>This event is live. Changes are already on its page.</p>;
  const items = publishList(event);
  const left = items.filter((item) => !item.done).length;
  return (
    <section aria-label="Ready to publish" className={CARD}>
      <ul className="flex flex-col gap-2 px-3 py-3.5">
        {items.map(({ label, done, section, action = "Add" }) => {
          const Icon = done ? CircleCheck : Circle;
          return (
            <li key={label} className={cn("flex items-center gap-2.5 text-[13px] leading-5", done ? "text-muted-foreground" : "text-foreground")}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{label}<span className="sr-only">{done ? ", done" : ", missing"}</span></span>
              {done ? null : <QuietButton className="-my-1" aria-label={`${action} ${label.toLowerCase()}`} onClick={() => onEdit(section)}>{action}</QuietButton>}
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-border py-2 pl-3 pr-2">
        <span className="text-xs leading-[18px] text-text-secondary">{left ? `${left} ${left === 1 ? "thing" : "things"} left` : "Everything is there"}</span>
        <Button size="sm" className="shrink-0 text-[13px]" onClick={onPublish}>Check and Publish</Button>
      </div>
    </section>
  );
}
