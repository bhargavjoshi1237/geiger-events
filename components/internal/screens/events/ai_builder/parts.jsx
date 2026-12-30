"use client";

import React from "react";

import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

// What every widget in the chat is built from.
export const CARD = "overflow-hidden rounded-xl border border-border bg-surface-card";

export function Swatch({ colour, className }) {
  return colour ? <span aria-hidden="true" className={cn("shrink-0 border border-border-strong", className)} style={{ backgroundColor: colour }} /> : null;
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
