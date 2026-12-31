"use client";

import React, { useEffect, useId, useState } from "react";
import {
  AppWindow, Calendar, Check, ChevronDown, ChevronUp, CircleSlash, Eye, FileText, ListCollapse, Link2, Loader2, Palette, Pencil, Search, SlidersHorizontal, Smartphone, TriangleAlert,
} from "lucide-react";

import { stepsTitle, timeText } from "@/lib/ai_builder/steps";
import { cn } from "@/lib/utils";
import { CARD } from "./parts";

const ICONS = {
  list_events: Search, read_event: Calendar, find_settings: Search, read_settings: SlidersHorizontal, read_link: Link2, read_colours: Palette, attach_file: FileText,
  open_screen: AppWindow, show_section: Eye, summary: ListCollapse, update_basics: Pencil, update_settings: Pencil, update_list: Pencil, update_design: Palette, update_phone: Smartphone,
};
const ENDED = { failed: TriangleAlert, stopped: CircleSlash };

function Spinner() {
  return <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
}

// Counts on by itself until there is an end.
function Time({ from, to }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!from || to) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [from, to]);
  const text = from ? timeText((to || now) - from) : "";
  return text ? <span className="shrink-0 text-xs tabular-nums text-text-secondary">{text}</span> : null;
}

export function Thinking({ since }) {
  return (
    <p className="flex items-center gap-2.5 text-sm leading-[22px] text-muted-foreground"><Spinner />Thinking<Time from={since} /></p>
  );
}

function Step({ step }) {
  const Icon = ENDED[step.state] ?? ICONS[step.name] ?? Check;
  return (
    <li className={cn("flex items-start gap-2.5 text-[13px] leading-5", step.state === "failed" ? "text-destructive-text" : step.state === "running" ? "text-foreground" : "text-muted-foreground")}>
      <span className="flex h-5 shrink-0 items-center">{step.state === "running" ? <Spinner /> : <Icon className="size-4" aria-hidden="true" />}</span>
      <span className="min-w-0 break-words">
        {step.label}{step.state === "stopped" ? ", stopped" : ""}
        {step.message ? <span className="block text-xs leading-[18px] text-text-secondary">{step.message}</span> : null}
      </span>
    </li>
  );
}

// A run of steps as one line that opens to show each. It stays open while it works and when something went wrong, unless the person says otherwise.
export function StepsCard({ steps, live }) {
  const [choice, setChoice] = useState(null);
  const list = useId();
  const more = steps.length > 1 || Boolean(steps[0].message);
  const open = more && (choice ?? (live || steps.some((step) => step.state === "failed")));
  const Icon = steps.every((step) => step.state === "failed") ? TriangleAlert : steps.at(-1).state === "stopped" ? CircleSlash : Check;
  const Chevron = open ? ChevronUp : ChevronDown;
  const title = live ? (steps.findLast((step) => step.state === "running")?.label ?? "Thinking") : stepsTitle(steps);
  const line = (
    <>
      <span className="flex shrink-0 text-muted-foreground">{live ? <Spinner /> : <Icon className="size-4" aria-hidden="true" />}</span>
      <span className={cn("min-w-0 flex-1", more ? "truncate" : "break-words")} title={more ? title : undefined}>{title}</span>
      <Time from={steps[0].from} to={live ? null : steps.at(-1).to} />
    </>
  );
  const row = "flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] leading-5 text-foreground";
  return (
    <div className={CARD}>
      {more ? (
        <button type="button" aria-expanded={open} aria-controls={list} onClick={() => setChoice(!open)} className={cn(row, "rounded-xl outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>
          {line}<Chevron className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
        </button>
      ) : <div className={row}>{line}</div>}
      {open ? <ul id={list} className="flex flex-col gap-2.5 border-t border-border p-3">{steps.map((step) => <Step key={step.id} step={step} />)}</ul> : null}
    </div>
  );
}
