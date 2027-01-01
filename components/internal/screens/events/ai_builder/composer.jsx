"use client";

import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, CornerUpLeft, Paperclip, SquareDashedMousePointer, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { keepDraft, readDraft } from "@/lib/ai_builder/handoff";
import { MAX_WORDS, quoteOf } from "@/lib/ai_builder/message";
import { cn } from "@/lib/utils";
import { FileTile } from "./person_message";

const MAX_HEIGHT = 208;
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const FULL = `One message can carry up to ${MAX_FILES} files and selected parts.`;
export const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

// Keeps what can be read and says why the rest can't. `taken` counts what else goes with the message.
export function acceptFiles(current, incoming, taken = 0) {
  const added = [];
  for (const file of incoming) {
    if (!FILE_TYPES.includes(file.type)) toast.error(`${file.name} can't be read. Attach a picture or a PDF.`);
    else if (file.size > MAX_BYTES) toast.error(`${file.name} is over 10 MB.`);
    else if (current.length + added.length + taken >= MAX_FILES) {
      toast.error(FULL);
      break;
    } else added.push(file);
  }
  return added.length ? [...current, ...added] : current;
}

function Chip({ name, picked, onRemove }) {
  return (
    <li className="inline-flex h-9 max-w-[240px] items-center gap-2 rounded-[10px] border border-border bg-surface-card px-1.5 text-[13px] text-foreground">
      <FileTile name={name} picked={picked} />
      <span className="truncate" title={name}>{name}</span>
      <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={`Remove ${name}`} onClick={onRemove}><X /></Button>
    </li>
  );
}

export function FileChips({ files, picks = [], onRemove, onUnpick, className }) {
  if (!files.length && !picks.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2 px-2.5 pt-2.5", className)}>
      {picks.map((pick) => <Chip key={pick.id} name={pick.label} picked onRemove={() => onUnpick(pick.id)} />)}
      {files.map((file, i) => <Chip key={`${file.name}-${i}`} name={file.name} onRemove={() => onRemove(i)} />)}
    </ul>
  );
}

export function AttachButton({ onFiles, disabled, label }) {
  const input = useRef(null);
  return (
    <>
      <input ref={input} type="file" multiple hidden accept={FILE_TYPES.join(",")} onChange={(e) => {
        onFiles([...e.target.files]);
        e.target.value = "";
      }} />
      <Button type="button" variant="ghost" size={label ? "sm" : "icon-sm"} className="text-muted-foreground hover:text-foreground" disabled={disabled}
        aria-label={label ? undefined : "Attach a poster or PDF"} title={label ? undefined : "Attach a poster or PDF"} onClick={() => input.current?.click()}>
        <Paperclip />{label}
      </Button>
    </>
  );
}

function QuoteChip({ quote, onRemove }) {
  return (
    <div className="mx-2.5 mt-2.5 flex items-start gap-2 rounded-lg bg-surface-hover py-2 pl-2.5 pr-1 text-xs leading-[18px] text-text-secondary dark:text-muted-foreground">
      <CornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p className="line-clamp-2 min-w-0 flex-1 break-words"><span className="sr-only">Replying to: </span>{quote}</p>
      <Button type="button" variant="ghost" size="icon-xs" className="-my-0.5 shrink-0 text-muted-foreground" aria-label="Remove the quoted part" onClick={onRemove}><X /></Button>
    </div>
  );
}

// The picture's name says which part it shows, so two of the same part get a number.
function withPick(picks, { label, about }, picture) {
  const same = picks.filter((pick) => pick.kind === label).length;
  const name = same ? `${label} (${same + 1})` : label;
  return [...picks, { id: crypto.randomUUID(), kind: label, label: name, about, picture: picture.then((blob) => blob && new File([blob], `${name}.jpg`, { type: blob.type })) }];
}

// Enter sends, Shift+Enter adds a line, Esc stops. Typing stays open while a reply is running. `onSelect` starts and stops choosing a part of the page. `children` go beside the attach button and `aside` beside the send button.
export function Composer({ ref, eventId, onSend, onStop, working, ready: open, placeholder, picking, onSelect, aside, children }) {
  const [text, setText] = useState(() => readDraft(eventId).text);
  const [files, setFiles] = useState(() => readDraft(eventId).files);
  const [quote, setQuote] = useState(() => readDraft(eventId).quote);
  const [picks, setPicks] = useState(() => readDraft(eventId).picks);
  const box = useRef(null);
  const ready = open && Boolean(text.trim() || files.length);

  const add = (incoming) => setFiles((prev) => acceptFiles(prev, incoming, picks.length));
  const select = () => {
    if (!picking && files.length + picks.length >= MAX_FILES) toast.error(FULL);
    else onSelect();
  };
  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    fill: (value) => {
      setText(value);
      box.current?.focus();
    },
    attach: (incoming) => add(incoming),
    reply: (words) => {
      setQuote(quoteOf(words));
      box.current?.focus();
    },
    pick: (part, picture) => {
      setPicks((prev) => withPick(prev, part, picture));
      box.current?.focus();
    },
  }));

  useEffect(() => keepDraft(eventId, { text, files, picks, quote }), [eventId, text, files, picks, quote]);

  // Ready to type on a computer; on a phone this would only throw up the keyboard.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const submit = () => {
    if (!ready || onSend({ text, files, picks, quote }) === false) return;
    setText("");
    setFiles([]);
    setPicks([]);
    setQuote("");
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape" && working) {
      e.preventDefault();
      onStop();
    }
  };

  const onPaste = (e) => {
    const pasted = [...e.clipboardData.files];
    // Copied rich text also carries a picture of itself; that stays text.
    if (!pasted.length || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    add(pasted);
  };

  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      submit();
    }} className="rounded-[14px] border border-border bg-surface-card transition-colors focus-within:border-border-strong">
      {quote ? <QuoteChip quote={quote} onRemove={() => {
        setQuote("");
        box.current?.focus();
      }} /> : null}
      <FileChips files={files} picks={picks} onUnpick={(id) => setPicks((prev) => prev.filter((pick) => pick.id !== id))} onRemove={(index) => setFiles((prev) => prev.filter((_, i) => i !== index))} />
      <textarea ref={box} rows={1} value={text} maxLength={MAX_WORDS} placeholder={picks.length ? "What should change here?" : placeholder} aria-label="Message"
        onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste}
        className="scrollbar-subtle block w-full resize-none bg-transparent px-3.5 pb-1 pt-3.5 text-base leading-6 text-foreground placeholder:text-text-tertiary focus:outline-none md:text-sm md:leading-[22px]" />
      <div className="flex items-center gap-1 px-2 pb-2 pt-1">
        <AttachButton onFiles={add} />
        <Button type="button" variant="ghost" size="icon-sm" className={cn("text-muted-foreground hover:text-foreground", picking && "bg-surface-hover text-foreground")} disabled={!open} aria-pressed={picking}
          aria-label="Select a part of the page" title="Select a part of the page" onClick={select}><SquareDashedMousePointer /></Button>
        {children}
        <span className="flex-1" />
        {aside}
        {working ? (
          <Button type="button" size="icon-sm" variant="outline" className="rounded-full border-border-strong bg-transparent" aria-label="Stop" title="Stop (Esc)" onClick={onStop}><span className="size-2.5 rounded-[2px] bg-current" /></Button>
        ) : null}
        {!working || ready ? (
          <Button type="submit" size="icon-sm" className="rounded-full disabled:bg-border-strong disabled:text-background disabled:opacity-100" disabled={!ready} aria-label="Send" title="Send (Enter)"><ArrowUp /></Button>
        ) : null}
      </div>
    </form>
  );
}
