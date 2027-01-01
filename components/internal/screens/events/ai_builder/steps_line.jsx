"use client";

import React, { useEffect, useId, useState } from "react";
import {
  AppWindow, Calendar, Camera, Check, CircleSlash, Eye, FileText, ListCollapse, Link2, Loader2, Palette, Pencil, Search, SlidersHorizontal, Smartphone, TriangleAlert,
} from "lucide-react";

import { stepsTitle, timeText } from "@/lib/ai_builder/steps";
import { cn } from "@/lib/utils";
import { LINE, LINE_MORE, LineIcon, LineToggle } from "./parts";

const ICONS = {
  list_events: Search, read_event: Calendar, find_settings: Search, read_settings: SlidersHorizontal, read_link: Link2, read_colours: Palette, attach_file: FileText,
  open_screen: AppWindow, show_section: Eye, look_at_page: Eye, take_pictures: Camera, summary: ListCollapse, update_basics: Pencil, update_settings: Pencil, update_list: Pencil, update_design: Palette, update_phone: Smartphone,
};
const ENDED = { failed: TriangleAlert, stopped: CircleSlash };

function Spinner() {
  return <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
}

// Counts on by itself until there is an end. While it runs it has its own line under the step, kept free so nothing jumps when the count starts; after that it stands at the end of the line.
function Time({ from, to }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!from || to) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [from, to]);
  const text = from ? timeText((to || now) - from) : "";
  return text || !to ? <span className={cn("text-xs leading-[18px] tabular-nums text-text-secondary", to ? "ml-auto shrink-0" : "block min-h-[18px]")}>{text}</span> : null;
}

export function Thinking({ since }) {
  return (
    <div data-line="" className={cn(LINE, "items-center text-muted-foreground")}>
      <LineIcon><Spinner /></LineIcon>
      <span className="min-w-0 py-1">Thinking<Time from={since} /></span>
    </div>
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

// A run of steps as one line. Several open to show each; what a single one found stands under it.
export function StepsLine({ steps, live }) {
  const [open, setOpen] = useState(false);
  const list = useId();
  const last = steps.at(-1);
  const several = steps.length > 1;
  const Icon = steps.every((step) => step.state === "failed") ? TriangleAlert : last.state === "stopped" ? CircleSlash : Check;
  const title = live ? (steps.findLast((step) => step.state === "running")?.label ?? "Thinking") : stepsTitle(steps);
  const note = several || live ? "" : last.message;
  const time = steps[0].from ? <Time from={steps[0].from} to={live ? null : last.to} /> : null;
  const line = <span className="min-w-0 break-words py-1">{title}{live ? time : null}</span>;
  return (
    <div data-line="">
      <div className={cn(LINE, "items-center text-muted-foreground")}>
        <LineIcon>{live ? <Spinner /> : <Icon className="size-4" aria-hidden="true" />}</LineIcon>
        {several ? <LineToggle open={open} aria-controls={list} onClick={() => setOpen(!open)} className="min-w-0">{line}</LineToggle> : line}
        {live ? null : time}
      </div>
      {note ? <p className="break-words pb-1 pl-[26px] text-xs leading-[18px] text-text-secondary">{note}</p> : null}
      {several && open ? <ul id={list} className={LINE_MORE}>{steps.map((step) => <Step key={step.id} step={step} />)}</ul> : null}
    </div>
  );
}
