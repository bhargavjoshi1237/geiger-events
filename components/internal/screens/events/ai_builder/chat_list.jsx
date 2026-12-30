"use client";

import React, { useEffect, useRef, useState } from "react";
import { Copy, Loader2, MoreHorizontal, Pencil, Pin, PinOff, SearchX, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { LoadError, SearchInput, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@geiger/ui/dropdown-menu";
import { Input } from "@geiger/ui/input";
import { groupChats, metaOf, titleOf } from "@/lib/ai_builder/chat_list";
import { cn } from "@/lib/utils";

const SEARCH_FROM = 6;

function Rename({ chat, onDone }) {
  const [name, setName] = useState(() => titleOf(chat));
  const over = useRef(false);
  const end = (save) => {
    if (over.current) return;
    over.current = true;
    onDone(save && name.trim() && name.trim() !== titleOf(chat) ? name.trim() : null);
  };
  return (
    <form className="px-2 py-1.5" onSubmit={(event) => {
      event.preventDefault();
      end(true);
    }}>
      <Input autoFocus value={name} maxLength={80} aria-label="Chat name" onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} onBlur={() => end(true)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          end(false);
        }} />
    </form>
  );
}

function ChatRow({ chat, current, status, busy, onOpen, onRename, onPin, onCopy, onDelete }) {
  // The menu gives focus back to its button when it closes, which would take it from the name field.
  const renaming = useRef(false);
  return (
    <div className={cn("group flex items-center gap-1 rounded-lg pr-1.5 transition-colors hover:bg-surface-hover", current && "bg-surface-hover")}>
      <button type="button" aria-current={current || undefined} disabled={busy} onClick={onOpen} className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex items-center gap-1.5">
          {chat.pinned ? <Pin className="size-3 shrink-0 fill-current text-muted-foreground" aria-label="Pinned" /> : null}
          <span className="truncate text-sm font-medium text-foreground">{titleOf(chat)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-text-secondary">
          {status === "working" ? <><Loader2 className="size-3 animate-spin" />Working</> : status === "waiting" ? "Waiting for you" : metaOf(chat)}
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="shrink-0 text-muted-foreground hover:text-foreground" disabled={busy} aria-label={`Options for ${titleOf(chat)}`}>{busy ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40" onCloseAutoFocus={(event) => {
          if (renaming.current) event.preventDefault();
          renaming.current = false;
        }}>
          <DropdownMenuItem onSelect={() => {
            renaming.current = true;
            onRename();
          }}><Pencil />Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={onCopy}><Copy />Duplicate</DropdownMenuItem>
          <DropdownMenuItem onSelect={onPin}>{chat.pinned ? <><PinOff />Unpin</> : <><Pin />Pin</>}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={status === "working"} onSelect={onDelete}><Trash2 />Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// Every chat about this event, to go back to, rename, pin, duplicate or delete. `renameFirst` is the chat to start renaming at once.
export function ChatList({ chats, list, currentId, renameFirst = null, onClose }) {
  const { saved, failed, open } = list;
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState(renameFirst);
  const [busy, setBusy] = useState(null);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    chats.load();
  }, [chats]);

  const run = async (chat, work) => {
    setBusy(chat.id);
    try {
      await work();
      return true;
    } catch (error) {
      toast.error(error.message);
      return false;
    } finally {
      setBusy(null);
    }
  };
  const remove = async (chat) => {
    const sure = await confirm({ title: "Delete this chat?", description: `"${titleOf(chat)}" is deleted for good. What it changed on the event stays.`, action: "Delete Chat", destructive: true });
    if (sure && (await run(chat, () => chats.remove(chat.id)))) toast.success("Chat deleted.");
  };

  if (!saved) {
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-center px-3">
        {failed ? <LoadError what="your chats" onRetry={chats.load} /> : <LogoLoading size={40} className="mx-auto" aria-label="Loading your chats" />}
      </div>
    );
  }
  const groups = groupChats(saved, search);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {saved.length >= SEARCH_FROM ? <div className="shrink-0 px-3 pt-3"><SearchInput value={search} onChange={setSearch} placeholder="Search chats…" className="w-full" /></div> : null}
      <div className="scrollbar-subtle min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {groups.length ? groups.map(({ label, items }) => (
          <section key={label} aria-label={label}>
            <h3 className="px-3 pb-1 text-xs text-text-tertiary">{label}</h3>
            {items.map((chat) => (renaming === chat.id ? (
              <Rename key={chat.id} chat={chat} onDone={(name) => {
                setRenaming(null);
                if (name) run(chat, () => chats.rename(chat.id, name));
              }} />
            ) : (
              <ChatRow key={chat.id} chat={chat} current={chat.id === currentId} status={open[chat.id]?.status} busy={busy === chat.id}
                onOpen={() => {
                  chats.select(chat.id);
                  onClose();
                }}
                onRename={() => setRenaming(chat.id)}
                onPin={() => run(chat, () => chats.pin(chat.id, !chat.pinned))}
                onCopy={async () => {
                  if (await run(chat, () => chats.copy(chat.id, { title: `${titleOf(chat)} (copy)` }))) onClose();
                }}
                onDelete={() => remove(chat)} />
            )))}
          </section>
        )) : <SectionEmpty compact icon={search ? SearchX : undefined} title={search ? "No chats match" : "No chats yet"} description={search ? "Try a different search." : "Chats about this event show up here."} />}
      </div>
      {saved.length ? <p className="shrink-0 border-t border-border/70 px-5 py-2.5 text-xs leading-5 text-text-secondary">Chats are kept for 90 days after their last message. Pinned chats stay.</p> : null}
      {dialog}
    </div>
  );
}
