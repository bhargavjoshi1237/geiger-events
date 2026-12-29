"use client";

import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, FileText, Paperclip, Square, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { keepDraft, readDraft } from "@/lib/ai_builder/handoff";
import { MAX_WORDS } from "@/lib/ai_builder/message";
import { cn } from "@/lib/utils";

const MAX_HEIGHT = 208;
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
export const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

// Keeps what can be read and says why the rest can't.
export function acceptFiles(current, incoming) {
  const added = [];
  for (const file of incoming) {
    if (!FILE_TYPES.includes(file.type)) toast.error(`${file.name} can't be read. Attach a picture or a PDF.`);
    else if (file.size > MAX_BYTES) toast.error(`${file.name} is over 10 MB.`);
    else if (current.length + added.length >= MAX_FILES) {
      toast.error(`You can attach up to ${MAX_FILES} files at once.`);
      break;
    } else added.push(file);
  }
  return added.length ? [...current, ...added] : current;
}

export function FileChips({ files, onRemove, className }) {
  if (!files.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1.5 px-3 pt-3", className)}>
      {files.map((file, i) => (
        <li key={`${file.name}-${i}`} className="inline-flex h-7 max-w-[240px] items-center gap-1.5 rounded-md border border-border bg-surface-subtle pl-2 pr-0.5 text-xs text-foreground">
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{file.name}</span>
          <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={`Remove ${file.name}`} onClick={() => onRemove(i)}><X /></Button>
        </li>
      ))}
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

// Enter sends, Shift+Enter adds a line, Esc stops. Typing stays open while a reply is running.
export function Composer({ ref, eventId, onSend, onStop, working, ready: open, placeholder }) {
  const [text, setText] = useState(() => readDraft(eventId).text);
  const [files, setFiles] = useState(() => readDraft(eventId).files);
  const box = useRef(null);
  const ready = open && Boolean(text.trim() || files.length);

  const add = (incoming) => setFiles((prev) => acceptFiles(prev, incoming));
  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    fill: (value) => {
      setText(value);
      box.current?.focus();
    },
    attach: (incoming) => add(incoming),
  }), []);

  useEffect(() => keepDraft(eventId, { text, files }), [eventId, text, files]);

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
    if (!ready || onSend({ text, files }) === false) return;
    setText("");
    setFiles([]);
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
    }} className="rounded-2xl border border-border bg-surface-card shadow-sm transition-colors focus-within:border-border-strong">
      <FileChips files={files} onRemove={(index) => setFiles((prev) => prev.filter((_, i) => i !== index))} />
      <textarea ref={box} rows={1} value={text} maxLength={MAX_WORDS} placeholder={placeholder} aria-label="Message"
        onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste}
        className="scrollbar-subtle block w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-base leading-6 text-foreground placeholder:text-text-tertiary focus:outline-none md:text-sm md:leading-6" />
      <div className="flex items-center gap-2 px-2 pb-2 pt-1">
        <AttachButton onFiles={add} />
        <span className="flex-1" />
        {working ? (
          <Button type="button" size="icon-sm" variant="outline" className="rounded-full" aria-label="Stop" title="Stop (Esc)" onClick={onStop}><Square className="size-3 fill-current" /></Button>
        ) : null}
        {!working || ready ? (
          <Button type="submit" size="icon-sm" className="rounded-full" disabled={!ready} aria-label="Send" title="Send (Enter)"><ArrowUp /></Button>
        ) : null}
      </div>
    </form>
  );
}
