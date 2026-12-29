"use client";

import React from "react";
import { ArrowLeft, MoreHorizontal } from "lucide-react";

import { Button } from "@geiger/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { creditRows, creditsPath, wholeCredits } from "@/lib/ai_builder/credits";

function Credits({ credits, organizationId }) {
  if (!credits) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="tabular-nums text-text-secondary hover:text-foreground">{wholeCredits(credits.left)} credits</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-3.5">
        <dl className="space-y-1.5 text-sm">
          {creditRows(credits).map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-3">
              <dt className="text-text-secondary">{label}</dt>
              <dd className="tabular-nums text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        {organizationId ? (
          <Button size="sm" variant="outline" className="w-full" asChild><a href={creditsPath(organizationId)} target="_blank" rel="noreferrer">Buy Credits</a></Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function ChatHeader({ state, organizationId, onBack, onRestart }) {
  const { credits, model, models, working, turns, phase } = state;
  return (
    <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border/70 pl-2 pr-2">
      <Button size="sm" variant="ghost" className="text-text-secondary hover:text-foreground" onClick={onBack}><ArrowLeft />Event Editor</Button>
      <span className="flex-1" />
      <Credits credits={credits} organizationId={organizationId} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-foreground" aria-label="Conversation options"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem disabled={working || phase !== "ready" || !turns.length} onSelect={() => onRestart()}>New Conversation</DropdownMenuItem>
          {models.length > 1 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-text-secondary">Changing the model starts a new conversation</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={model?.id} onValueChange={(id) => id !== model?.id && onRestart(id)}>
                {models.map((item) => <DropdownMenuRadioItem key={item.id} value={item.id} disabled={working}>{item.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
