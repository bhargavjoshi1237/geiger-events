"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, CornerUpLeft } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { copyText } from "./reply_actions";

const GAP = 8;
// Phones hang drag handles under the selection, so the menu goes below them.
const HANDLES = 32;
const SETTLE_MS = 150;
const REPLY = "[data-reply]";

const elementOf = (node) => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement);

// The part of a selection that lies inside one reply, with its place on screen.
function readSelection(root) {
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const [from, to] = [range.startContainer, range.endContainer].map((node) => elementOf(node)?.closest(REPLY));
  const reply = from || to;
  if (!reply || !root.contains(reply)) return null;
  const part = range.cloneRange();
  if (!from) part.setStart(reply, 0);
  if (to !== reply) part.setEnd(reply, reply.childNodes.length);
  // The selection's own text keeps line breaks; a part of it doesn't, so that is only used when it reaches outside the reply.
  const text = (from === to ? selection.toString() : part.toString()).trim();
  const lines = [...part.getClientRects()].filter((rect) => rect.width && rect.height);
  if (!text || !lines.length) return null;
  const box = root.getBoundingClientRect();
  const [top, bottom] = [Math.min(...lines.map((line) => line.top)), Math.max(...lines.map((line) => line.bottom))];
  if (bottom < box.top || top > box.bottom) return null;
  const area = part.getBoundingClientRect();
  return { text, top, bottom, center: area.left + area.width / 2, box: { top: box.top, bottom: box.bottom } };
}

// Selecting part of a reply brings up our own menu instead of the browser's. iPhones always show their own as well, so there ours sits below the text.
export function SelectionMenu({ root, onReply }) {
  const [found, setFound] = useState(null);
  const [place, setPlace] = useState(null);
  const menu = useRef(null);

  useEffect(() => {
    const area = root.current;
    if (!area) return undefined;
    let timer;
    let pressed = false;
    const look = () => setFound(readSelection(area));
    // Waits until the selection stops moving, so the menu doesn't chase the pointer.
    const soon = () => {
      clearTimeout(timer);
      if (!pressed) timer = setTimeout(look, SETTLE_MS);
    };
    const onDown = () => {
      pressed = true;
    };
    const onUp = () => {
      pressed = false;
      soon();
    };
    const onContext = (event) => {
      const reply = event.target.closest?.(REPLY);
      if (!reply || event.target.closest("a") || !readSelection(area)) return;
      event.preventDefault();
      look();
    };
    const onKey = (event) => {
      if (event.key === "Escape" && readSelection(area)) window.getSelection().removeAllRanges();
    };
    document.addEventListener("selectionchange", soon);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", look);
    area.addEventListener("scroll", look, { passive: true });
    area.addEventListener("contextmenu", onContext);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", soon);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", look);
      area.removeEventListener("scroll", look);
      area.removeEventListener("contextmenu", onContext);
    };
  }, [root]);

  useLayoutEffect(() => {
    if (!found || !menu.current) return;
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const above = found.top - height - GAP;
    const below = Math.min(found.bottom + (touch ? HANDLES : GAP), found.box.bottom - height - GAP);
    setPlace({
      top: touch || above < found.box.top ? below : above,
      left: Math.min(Math.max(found.center - width / 2, GAP), window.innerWidth - width - GAP),
    });
  }, [found]);

  if (!found) return null;
  const done = (act) => () => {
    // Cleared first: doing it after the message box has focus would take its cursor away.
    window.getSelection()?.removeAllRanges();
    setFound(null);
    act(found.text);
  };
  return createPortal(
    // Pressing a button would clear the selection before the click arrives.
    <div ref={menu} role="toolbar" aria-label="Selected text" onMouseDown={(event) => event.preventDefault()} style={{ top: place?.top ?? 0, left: place?.left ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 flex select-none items-center gap-0.5 rounded-[9px] border border-border-strong bg-popover p-[3px] text-popover-foreground shadow-md">
      <Button type="button" size="sm" variant="ghost" className="h-7 rounded-md px-2 text-xs" onClick={done(onReply)}><CornerUpLeft className="size-3.5" />Reply</Button>
      <Button type="button" size="sm" variant="ghost" className="h-7 rounded-md px-2 text-xs" onClick={done(copyText)}><Copy className="size-3.5" />Copy</Button>
    </div>,
    document.body,
  );
}
