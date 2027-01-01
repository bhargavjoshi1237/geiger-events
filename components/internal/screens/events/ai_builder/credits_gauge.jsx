"use client";

import React from "react";
import { Coins } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { creditGauge, creditRows, creditsPath, usedCredits, wholeCredits } from "@/lib/ai_builder/credits";
import { cn } from "@/lib/utils";
import { Bar } from "./parts";

// What one reply used.
export function CreditsUsed({ amount }) {
  const used = usedCredits(amount);
  return used ? (
    <span title={used.label} className="flex h-7 items-center gap-1 px-1.5 text-xs tabular-nums text-text-secondary">
      <Coins className="size-3.5" aria-hidden="true" /><span aria-hidden="true">{used.short}</span><span className="sr-only">{used.label}</span>
    </span>
  ) : null;
}

// What is left to spend, next to the button that spends it. The numbers are one click away.
export function CreditsGauge({ credits, organizationId }) {
  if (!credits) return null;
  const { share, low } = creditGauge(credits);
  const label = `${wholeCredits(credits.left)} credits left`;
  const fill = low ? "bg-destructive-text" : undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className={cn("gap-1.5 px-2 text-muted-foreground hover:text-foreground", low && "text-destructive-text hover:text-destructive-text")} aria-label={label} title={label}>
          <Coins className="size-4" aria-hidden="true" />
          <Bar share={share} fill={fill} className="w-9" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-72 space-y-3 rounded-xl p-3.5">
        <p className="text-sm font-medium leading-5 text-foreground">{label}</p>
        <Bar share={share} fill={fill} />
        <dl className="space-y-1.5 text-[13px] leading-5 empty:hidden">
          {creditRows(credits).map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-3">
              <dt className="text-text-secondary">{name}</dt>
              <dd className="tabular-nums text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        {organizationId ? (
          <Button size="sm" variant="outline" className="w-full bg-transparent text-[13px]" asChild><a href={creditsPath(organizationId)} target="_blank" rel="noreferrer">Buy Credits</a></Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
