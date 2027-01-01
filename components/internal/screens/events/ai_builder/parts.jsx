"use client";

import React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

// Only for what waits on the person: a question, the publish list, a problem.
export const CARD = "overflow-hidden rounded-xl border border-border bg-surface-card";

// What the assistant did is a plain line. `data-line` lets lines that follow each other sit close together.
export const LINE = "flex min-h-7 items-start gap-2.5 text-[13px] leading-5";
export const LINE_MORE = "flex flex-col gap-2 pb-2 pl-[26px] pt-1";

export function LineIcon({ children }) {
  return <span className="flex h-7 w-4 shrink-0 items-center justify-center text-muted-foreground">{children}</span>;
}

// Opens and closes what is under a line.
export function LineToggle({ open, className, children, ...props }) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <button type="button" aria-expanded={open} className={cn("flex min-h-7 items-center gap-1.5 rounded-sm text-left outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", className)} {...props}>
      {children}<Chevron className="size-3.5 shrink-0" aria-hidden="true" />
    </button>
  );
}

export function Swatch({ colour, className }) {
  return colour ? <span aria-hidden="true" className={cn("shrink-0 border border-border-strong", className)} style={{ backgroundColor: colour }} /> : null;
}

// How much of something there is. The number belongs beside it or in its label.
export function Bar({ share, className, fill = "bg-foreground" }) {
  return (
    <span aria-hidden="true" className={cn("block h-1.5 overflow-hidden rounded-full bg-border-strong", className)}>
      <span className={cn("block h-full rounded-full", fill)} style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  );
}

export function QuietButton({ className, ...props }) {
  return <Button type="button" size="sm" variant="ghost" className={cn("h-7 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground", className)} {...props} />;
}

export function IconButton({ icon: Icon, label, className, iconClassName, ...props }) {
  return (
    <Button type="button" size="icon-sm" variant="ghost" className={cn("size-7 shrink-0 text-muted-foreground hover:text-foreground", className)} aria-label={label} title={label} {...props}>
      <Icon className={cn("size-[15px]", iconClassName)} />
    </Button>
  );
}
