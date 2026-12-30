"use client";

import React from "react";
import { ArrowLeft, ChevronDown, ClipboardCopy, Coins, Copy, History, MoreHorizontal, Pencil, SquarePen } from "lucide-react";

import { Button } from "@geiger/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { titleOf } from "@/lib/ai_builder/chat_list";
import { creditRows, creditsPath, wholeCredits } from "@/lib/ai_builder/credits";

// Bigger on a phone, where a finger has to hit it.
const ICON = "size-11 shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-[18px]! lg:size-8 lg:[&_svg]:size-4!";

function Credits({ credits, organizationId }) {
  if (!credits) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="hidden shrink-0 px-2 text-[13px] tabular-nums text-muted-foreground hover:text-foreground lg:inline-flex">{wholeCredits(credits.left)} credits</Button>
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

function Options({ state, keepsChats, organizationId, onNew, onRename, onCopyText, onDuplicate, onVersions }) {
  const { model, models, working, turns, credits } = state;
  const empty = !turns.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" className={ICON} aria-label="Chat options"><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {keepsChats ? (
          <>
            <DropdownMenuItem disabled={empty} onSelect={onRename}><Pencil />Rename Chat</DropdownMenuItem>
            <DropdownMenuItem disabled={empty || working} onSelect={onDuplicate}><Copy />Duplicate Chat</DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem disabled={empty} onSelect={onCopyText}><ClipboardCopy />Copy Chat as Text</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onVersions}><History />Event Versions</DropdownMenuItem>
        {credits && organizationId ? (
          <DropdownMenuItem asChild className="lg:hidden"><a href={creditsPath(organizationId)} target="_blank" rel="noreferrer"><Coins />Buy Credits<span className="ml-auto text-xs tabular-nums text-text-secondary">{wholeCredits(credits.left)} left</span></a></DropdownMenuItem>
        ) : null}
        {models.length > 1 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-text-secondary">Changing the model starts a new chat</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={model?.id} onValueChange={(id) => id !== model?.id && onNew(id)}>
              {models.map((item) => <DropdownMenuRadioItem key={item.id} value={item.id}>{item.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// `browsing` is the list of chats taking the place of the open one. `elsewhere` is whether another chat waits for the person.
export function ChatHeader({ state, keepsChats, organizationId, browsing, elsewhere, onBack, onBrowse, onNew, ...options }) {
  const { credits, turns, title, phase } = state;
  const name = phase !== "ready" ? "Chats" : turns.length || title ? titleOf({ title }) : "New Chat";
  return (
    <div className="flex h-14 shrink-0 items-center gap-0.5 border-b border-border px-2 lg:px-3">
      {browsing ? (
        <>
          <Button size="icon-sm" variant="ghost" className={ICON} aria-label="Back to the chat" title="Back to the chat" onClick={() => onBrowse(false)}><ArrowLeft /></Button>
          <h2 className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-foreground">Chats</h2>
        </>
      ) : (
        <>
          <Button size="icon-sm" variant="ghost" className={ICON} aria-label="Back to the event editor" title="Event Editor" onClick={onBack}><ArrowLeft /></Button>
          <div className="min-w-0 flex-1">
            {keepsChats ? (
              <Button size="sm" variant="ghost" className="max-w-full gap-1.5 px-2 text-foreground" title="All chats" onClick={() => onBrowse(true)}>
                <span className="truncate">{name}</span>
                {elsewhere ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                <span className="sr-only">{elsewhere ? ", show all chats, another one is waiting for you" : ", show all chats"}</span>
                <ChevronDown className="shrink-0 text-muted-foreground" />
              </Button>
            ) : phase === "opening" ? null : <h2 className="truncate px-2 text-sm font-medium text-foreground">{name}</h2>}
          </div>
        </>
      )}
      <Credits credits={credits} organizationId={organizationId} />
      <Button size="icon-sm" variant="ghost" className={ICON} aria-label="New chat" title="New Chat" disabled={phase === "opening"} onClick={() => onNew()}><SquarePen /></Button>
      {browsing ? null : <Options state={state} keepsChats={keepsChats} organizationId={organizationId} onNew={onNew} {...options} />}
    </div>
  );
}
