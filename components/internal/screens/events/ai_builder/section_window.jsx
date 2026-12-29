"use client";

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Maximize2, X } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { findScreen } from "@/lib/ai_builder/sections";
import { EventSavedContext, SharedEditingContext } from "@/lib/events/use-event-config";
import { WorkspaceUrlContext, useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { cn } from "@/lib/utils";
import { DRAFT_CHECK_ITEM } from "../draft_check/nav";
import { NAV_GROUPS, SECTIONS } from "../event_sections";
import { useDialogOpen } from "./use_dialog_open";

const ITEMS = new Map([...NAV_GROUPS.flatMap((group) => group.items), DRAFT_CHECK_ITEM].map((item) => [item.key, item]));
const MARGIN = 12;

// Dragged by its title bar, and kept inside the preview it floats over.
function useDrag(box) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const from = useRef(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    const area = box.current.parentElement.getBoundingClientRect();
    const now = box.current.getBoundingClientRect();
    from.current = {
      x: e.clientX, y: e.clientY, offset,
      minX: area.left + MARGIN - now.left, maxX: area.right - MARGIN - now.right,
      minY: area.top + MARGIN - now.top, maxY: area.bottom - 56 - now.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e) => {
    const start = from.current;
    if (!start) return;
    const clamp = (value, min, max) => Math.min(Math.max(value, Math.min(min, 0)), Math.max(max, 0));
    setOffset({ x: start.offset.x + clamp(e.clientX - start.x, start.minX, start.maxX), y: start.offset.y + clamp(e.clientY - start.y, start.minY, start.maxY) });
  };
  const onPointerUp = () => {
    from.current = null;
    setDragging(false);
  };
  return { offset, dragging, handle: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}

// One of the editor's own sections in a small window over the preview, so a change can be made without leaving the conversation.
// The assistant can change the same section meanwhile: what the person typed stays, and the rest follows.
export function SectionWindow({ section, event, dirty, saving, byPerson, onEdits, onDragging, onPatch, onCommit, onSave, onReload, onSaved, onNavigate, onFull, onViewLive, onDiscard, onClose }) {
  const box = useRef(null);
  const latest = useRef(event);
  const paused = useDialogOpen();
  const { offset, dragging, handle } = useDrag(box);
  const url = useWorkspaceUrl();
  const parentSaved = useContext(EventSavedContext);
  const item = ITEMS.get(section);
  const Section = SECTIONS[section];
  const screen = findScreen(section);
  const label = item?.label || screen?.label;

  useEffect(() => {
    latest.current = event;
  });
  useEffect(() => onDragging(dragging), [dragging, onDragging]);
  useEffect(() => {
    if (byPerson) box.current?.focus({ preventScroll: true });
  }, [section, byPerson]);

  // Links inside a section move between windows here instead of leaving the builder.
  const urlHere = useMemo(() => ({ ...url, setSection: onNavigate }), [url, onNavigate]);
  const saved = useMemo(() => (partial) => {
    parentSaved?.(partial);
    onSaved();
  }, [parentSaved, onSaved]);

  const stored = useCallback(() => latest.current, []);
  const shared = useMemo(() => ({ stored, onEdits, paused }), [stored, onEdits, paused]);

  const onKeyDown = (e) => {
    // Dialogs a section opens sit outside this box and close themselves.
    if (e.key === "Escape" && box.current.contains(e.target) && !e.defaultPrevented) {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div ref={box} role="dialog" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}
      // Moved with offsets rather than a transform, which would trap the full-screen views some sections open.
      style={{ "--dx": `${offset.x}px`, "--dy": `${offset.y}px` }}
      className="absolute inset-0 z-30 mx-auto flex flex-col overflow-hidden border-border bg-background shadow-xl outline-none animate-in fade-in-0 duration-150 motion-reduce:animate-none lg:bottom-auto lg:left-[calc(0.75rem+var(--dx))] lg:right-[calc(0.75rem-var(--dx))] lg:top-[calc(0.75rem+var(--dy))] lg:max-h-[calc(100%-1.5rem)] lg:max-w-[720px] lg:rounded-xl lg:border">
      <div {...handle} className={cn("flex h-12 shrink-0 touch-none select-none items-center gap-1 border-b border-border/70 pl-4 pr-2 lg:cursor-grab", dragging && "lg:cursor-grabbing")}>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{label}</h2>
        <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-foreground" aria-label="Open in the event editor" title="Open in the event editor" onClick={() => onFull(section)}><Maximize2 /></Button>
        <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-foreground" aria-label="Close" title="Close" onClick={onClose}><X /></Button>
      </div>
      {/* The bar above already names the section, so its own title is left out here. */}
      <div className="scrollbar-subtle @container min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 [&>div>div:first-child_h2.text-lg]:hidden">
        {screen?.full ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-text-secondary">{label} needs the whole page. This conversation will be here when you come back.</p>
            <Button size="sm" onClick={() => onFull(section)}>Open {label}</Button>
          </div>
        ) : (
          <WorkspaceUrlContext.Provider value={urlHere}>
            <EventSavedContext.Provider value={saved}>
              <SharedEditingContext.Provider value={shared}>
                <Section key={section} event={event} headerItem={item} onPatch={onPatch} onCommit={onCommit} onNavigate={onNavigate}
                  unsaved={dirty} onReload={onReload} onViewLive={onViewLive} onDiscard={onDiscard} />
              </SharedEditingContext.Provider>
            </EventSavedContext.Provider>
          </WorkspaceUrlContext.Provider>
        )}
      </div>
      {dirty ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/70 px-4 py-2.5">
          <span className="text-sm text-text-secondary">You have unsaved changes.</span>
          <Button size="sm" disabled={saving} onClick={onSave}>{saving ? <Loader2 className="animate-spin" /> : null}Save Changes</Button>
        </div>
      ) : null}
    </div>
  );
}
