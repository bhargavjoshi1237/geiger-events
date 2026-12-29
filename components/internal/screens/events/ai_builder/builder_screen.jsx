"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { SegmentedTabs } from "@/components/internal/shared/screen_kit";
import { useSidebar } from "@geiger/ui/sidebar";
import { editorFor, findScreen } from "@/lib/ai_builder/sections";
import { normalizeEvent } from "@/lib/supabase/events";
import { cn } from "@/lib/utils";
import { hasDraftCheck } from "../draft_check/nav";
import { SECTIONS } from "../event_sections";
import { Chat } from "./chat";
import { ChatHeader } from "./chat_header";
import { PreviewHeader } from "./preview_header";
import { PreviewPane } from "./preview_pane";
import { SectionWindow } from "./section_window";
import { useBuilder } from "./use_builder";

const WIDTH = { min: 340, max: 560, start: 400, step: 24 };
const PANES = [{ value: "chat", label: "Chat" }, { value: "page", label: "Page" }];

// Gives the builder the whole width while it's open, and puts the app's sidebar back after.
function useFullWidth() {
  const { open, setOpen } = useSidebar();
  const first = useRef({ open, setOpen });
  useEffect(() => {
    const { open: wasOpen, setOpen: change } = first.current;
    if (!wasOpen) return undefined;
    change(false);
    return () => change(true);
  }, []);
}

function Divider({ width, onChange, onDragging }) {
  const from = useRef(null);
  const clamp = (value) => Math.min(WIDTH.max, Math.max(WIDTH.min, value));
  const end = () => {
    from.current = null;
    onDragging(false);
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Resize the conversation" aria-valuenow={width} aria-valuemin={WIDTH.min} aria-valuemax={WIDTH.max} tabIndex={0}
      className="relative hidden w-px shrink-0 cursor-col-resize touch-none bg-border outline-none transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:w-3 after:content-[''] hover:bg-border-strong focus-visible:bg-ring lg:block"
      onPointerDown={(e) => {
        from.current = { x: e.clientX, width };
        e.currentTarget.setPointerCapture(e.pointerId);
        onDragging(true);
      }}
      onPointerMove={(e) => from.current && onChange(clamp(from.current.width + e.clientX - from.current.x))}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        const change = { ArrowLeft: -WIDTH.step, ArrowRight: WIDTH.step }[e.key];
        if (!change) return;
        e.preventDefault();
        onChange(clamp(width + change));
      }} />
  );
}

// Talk on the left, the event page on the right. `form` is the editor's own copy of the event, so both screens always agree.
export function BuilderScreen({ form, dirty, saving, onFollow, onPatch, onCommit, onSave, onRevert, onReload, onExit, onDiscard, onViewLive }) {
  useFullWidth();
  const [device, setDevice] = useState("lg");
  const [pane, setPane] = useState("chat");
  const [width, setWidth] = useState(WIDTH.start);
  const [dragging, setDragging] = useState(false);
  const [shown, setShown] = useState(null);
  const preview = useRef(null);

  const openSection = useCallback((section, byPerson = true) => {
    if (!SECTIONS[section]) return onExit(section);
    setShown({ section, byPerson });
    setPane("page");
  }, [onExit]);

  const showSection = useCallback(async (section) => {
    const screen = findScreen(section);
    return Boolean(screen?.part && (await preview.current?.show(screen.part)));
  }, []);

  const hooks = useMemo(() => ({
    onRow: (row) => onFollow(normalizeEvent(row)),
    openScreen: async (section) => {
      const screen = findScreen(section);
      if (!screen) return { content: "There is no section with that name.", is_error: true };
      openSection(section, false);
      return { content: `${screen.label} is open for them. They can edit it there while you talk.` };
    },
    showSection: async (section) => ({
      content: (await showSection(section)) ? "It's in view on the page preview." : "That section isn't on the page yet. It appears once it has something to show.",
    }),
  }), [onFollow, openSection, showSection]);
  const { state, runner } = useBuilder(form.id, hooks);
  const organizationId = state.organizationId;

  // A section open in the window reloads when the assistant or an undo changes it, so saving there can't bring old values back.
  const changes = useMemo(() => state.turns.flatMap((turn) => turn.parts.map((part) => part.change).filter(Boolean)), [state.turns]);
  const revision = useMemo(() => changes.filter((change) => change.section === shown?.section).map((change) => `${change.id}${change.undone ? "u" : ""}`).join(","), [changes, shown?.section]);

  const edited = useCallback((section) => runner.note(`The organizer edited ${findScreen(section)?.label || "the event"} by hand.`), [runner]);
  const onSectionSaved = useCallback(() => shown && edited(shown.section), [edited, shown]);

  const undo = async (turnId) => {
    try {
      const outcome = await runner.undo(turnId);
      if (!outcome) return;
      for (const item of outcome.skipped || []) toast.error(`${item.title} wasn't undone. ${item.reason}`);
      if (outcome.undone.length) toast.success(outcome.skipped?.length ? "The rest was undone." : "Changes undone.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  // Credits are bought in another tab, so look again when the person comes back.
  const waitingForCredits = state.problem?.code === "no_credits" || state.credits?.left < 1;
  useEffect(() => {
    if (!waitingForCredits) return undefined;
    const check = () => document.visibilityState === "visible" && runner.refresh();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [runner, waitingForCredits]);

  const publish = () => openSection(hasDraftCheck(form) ? "draftcheck" : "overview");
  const showChange = async (change) => {
    setPane("page");
    if (!(await showSection(change.section))) openSection(change.section);
  };

  return (
    <div className="absolute inset-0 flex min-h-0 flex-col overflow-hidden bg-background">
      <div className="border-b border-border/70 px-3 py-2 lg:hidden">
        <SegmentedTabs tabs={PANES} value={pane} onChange={setPane} fullWidth />
      </div>
      <div className="flex min-h-0 flex-1">
        <section aria-label="Conversation" style={{ "--chat-width": `${width}px` }} className={cn("min-h-0 w-full min-w-0 flex-col lg:flex lg:w-(--chat-width) lg:shrink-0", pane === "chat" ? "flex" : "hidden")}>
          <ChatHeader state={state} organizationId={organizationId} onBack={() => onExit("overview")} onRestart={(modelId) => runner.open({ resume: false, modelId })} />
          <Chat state={state} runner={runner} event={form} organizationId={organizationId} onShow={showChange} onEdit={openSection} onUndo={undo} onPublish={publish} />
        </section>
        <Divider width={width} onChange={setWidth} onDragging={setDragging} />
        <section aria-label="Event page" className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex", pane === "page" ? "flex" : "hidden")}>
          <PreviewHeader event={form} device={device} onDevice={setDevice} onEdit={openSection} onPublish={publish} onViewLive={onViewLive} />
          <div className="relative flex min-h-0 flex-1 flex-col">
            <PreviewPane ref={preview} event={form} device={device} still={dragging} onEdit={(part) => openSection(editorFor(part))} />
            {shown ? (
              <SectionWindow section={shown.section} revision={revision} byPerson={shown.byPerson} event={form} dirty={dirty} saving={saving} onDragging={setDragging}
                onPatch={onPatch} onCommit={async (partial) => {
                  const ok = await onCommit(partial);
                  if (ok) edited(shown.section);
                  return ok;
                }} onSave={async () => {
                  await onSave();
                  edited(shown.section);
                }} onRevert={onRevert} onReload={onReload} onSaved={onSectionSaved}
                onNavigate={openSection} onFull={onExit} onPreview={() => !dirty && setShown(null)} onViewLive={onViewLive} onDiscard={onDiscard} onClose={() => setShown(null)} />
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
