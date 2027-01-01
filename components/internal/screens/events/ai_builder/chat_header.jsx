"use client";

import React, { useRef } from "react";
import { ArrowLeft, ChevronDown, ClipboardCopy, Copy, History, MoreHorizontal, Pencil, SquarePen } from "lucide-react";

import { Button } from "@geiger/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import { titleOf } from "@/lib/ai_builder/chat_list";
import { ThinkingSlider } from "./thinking_slider";
import { cn } from "@/lib/utils";

// Bigger on a phone, where a finger has to hit it.
const ICON = "size-11 shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-[18px]! lg:size-8 lg:[&_svg]:size-4!";

function Options({ state, keepsChats, onNew, onRename, onCopyText, onDuplicate, onEffort }) {
  const { model, models, effort, efforts, working, turns } = state;
  const empty = !turns.length;
  const slider = useRef(null);
  // A menu moves with the arrow keys and has no use for Tab, so Tab goes between its items and the slider.
  const onKeyDown = (event) => {
    const handle = slider.current?.querySelector("[role=slider]");
    if (event.key !== "Tab" || !handle) return;
    event.preventDefault();
    (document.activeElement === handle ? event.currentTarget : handle).focus();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" className={ICON} aria-label="Chat options"><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" onKeyDown={onKeyDown}>
        {keepsChats ? (
          <>
            <DropdownMenuItem disabled={empty} onSelect={onRename}><Pencil />Rename Chat</DropdownMenuItem>
            <DropdownMenuItem disabled={empty || working} onSelect={onDuplicate}><Copy />Duplicate Chat</DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem disabled={empty} onSelect={onCopyText}><ClipboardCopy />Copy Chat as Text</DropdownMenuItem>
        {models.length > 1 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-text-secondary">Changing the model starts a new chat</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={model?.id} onValueChange={(id) => id !== model?.id && onNew(id)}>
              {models.map((item) => <DropdownMenuRadioItem key={item.id} value={item.id}>{item.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {effort ? (
          <>
            <DropdownMenuSeparator />
            <ThinkingSlider ref={slider} levels={efforts} value={effort} onChange={onEffort} />
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// On a computer the way back to the editor is beside the event's name; on a phone the page is another tab, so it stays here. `browsing` is the list of chats taking the place of the open one. `elsewhere` is whether another chat waits for the person.
export function ChatHeader({ state, keepsChats, browsing, elsewhere, onBack, onBrowse, onNew, onVersions, ...options }) {
  const { turns, title, phase } = state;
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
          <Button size="icon-sm" variant="ghost" className={cn(ICON, "lg:hidden")} aria-label="Back to the event editor" title="Event Editor" onClick={onBack}><ArrowLeft /></Button>
          <div className="min-w-0 flex-1 lg:-ml-1">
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
      <Button size="icon-sm" variant="ghost" className={ICON} aria-label="Event versions" title="Event Versions" onClick={onVersions}><History /></Button>
      <Button size="icon-sm" variant="ghost" className={ICON} aria-label="New chat" title="New Chat" disabled={phase === "opening"} onClick={() => onNew()}><SquarePen /></Button>
      {browsing ? null : <Options state={state} keepsChats={keepsChats} onNew={onNew} {...options} />}
    </div>
  );
}
