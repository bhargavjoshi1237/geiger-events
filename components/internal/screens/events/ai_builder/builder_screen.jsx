"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

import { SegmentedTabs } from "@/components/internal/shared/screen_kit";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { useSidebar } from "@geiger/ui/sidebar";
import { titleOf } from "@/lib/ai_builder/chat_list";
import { describePage, partOf } from "@/lib/ai_builder/look";
import { describePick } from "@/lib/ai_builder/pick";
import { editorFor, findScreen } from "@/lib/ai_builder/sections";
import { describePictures } from "@/lib/ai_builder/shoot";
import { changesAfter, chatText, onPhone } from "@/lib/ai_builder/turns";
import { getEvent, normalizeEvent } from "@/lib/supabase/events";
import { cn } from "@/lib/utils";
import { saveVersion } from "@/lib/supabase/event_versions";
import { hasDraftCheck } from "../draft_check/nav";
import { SECTIONS } from "../event_sections";
import { NameDialog } from "../versions/name_dialog";
import { openSharedPage } from "../versions/shared_pages";
import { versionsChanged } from "../versions/use_versions";
import { Chat } from "./chat";
import { ChatHeader } from "./chat_header";
import { ChatList } from "./chat_list";
import { PickHeader, PreviewHeader } from "./preview_header";
import { PreviewPane } from "./preview_pane";
import { PublishDialog } from "./publish_dialog";
import { copyText } from "./reply_actions";
import { SectionWindow } from "./section_window";
import { useBuilder } from "./use_builder";
import { useDialogOpen } from "./use_dialog_open";

const WIDTH = { min: 340, max: 560, start: 400, step: 24 };
const ONLY_PHONE = { content: "They are on a phone, so only the phone page can be looked at." };
const OUT_OF_VIEW = { content: "The page isn't on their screen right now, so it can't be looked at. Go by the settings instead, and don't say how it looks." };
const NOT_ON_PAGE = "That section isn't on the page yet. It appears once it has something to show.";
const panes = (waiting) => [
  { value: "chat", label: waiting ? <>Chat<span className="size-1.5 rounded-full bg-primary" /><span className="sr-only">, waiting for you</span></> : "Chat" },
  { value: "page", label: "Page" },
];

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

// Moving it sets the width on the chat itself and React hears about it at the end, so the chat and the page aren't drawn again on every move.
function Divider({ width, chat, onChange, onDragging }) {
  const from = useRef(null);
  const clamp = (value) => Math.min(WIDTH.max, Math.max(WIDTH.min, value));
  const end = () => {
    if (!from.current) return;
    onChange(from.current.now);
    from.current = null;
    onDragging(false);
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Resize the chat" aria-valuenow={width} aria-valuemin={WIDTH.min} aria-valuemax={WIDTH.max} tabIndex={0}
      className="relative hidden w-px shrink-0 cursor-col-resize touch-none bg-border outline-none transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:w-3 after:content-[''] hover:bg-border-strong focus-visible:bg-ring lg:block"
      onPointerDown={(e) => {
        from.current = { x: e.clientX, width, now: width };
        e.currentTarget.setPointerCapture(e.pointerId);
        onDragging(true);
      }}
      onPointerMove={(e) => {
        if (!from.current) return;
        from.current.now = clamp(from.current.width + e.clientX - from.current.x);
        chat.current.style.setProperty("--chat-width", `${from.current.now}px`);
      }}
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
export function BuilderScreen({ form, dirty, saving, onFollow, onPatch, onCommit, onSave, onRevert, onReload, onExit, onDiscard, onViewLive, pending }) {
  useFullWidth();
  const { isMobile } = useSidebar();
  const [device, setDevice] = useState("lg");
  const [pane, setPane] = useState("chat");
  const [width, setWidth] = useState(WIDTH.start);
  const [picked, setShown] = useState(null);
  // Publishing ends the checklist, so the window moves on to Overview.
  const shown = picked?.section === "draftcheck" && !hasDraftCheck(form) ? { ...picked, section: "overview" } : picked;
  const preview = useRef(null);
  const screen = useRef(null);
  // The page lets go of the pointer while something is dragged over it.
  const setDragging = useCallback((on) => screen.current?.toggleAttribute("data-dragging", on), []);
  const page = useRef(null);
  const opener = useRef(null);
  const chat = useRef(null);
  const composer = useRef(null);
  // Choosing a part of the page for the next message: "" when not, "on", or "adding" while its picture is taken.
  const [picking, setPicking] = useState("");

  // Counts what was saved by hand. A change asked for before the last of these can come back older than what is saved, and so can one after leaving.
  const saves = useRef(0);
  useEffect(() => () => {
    saves.current += 1;
  }, []);

  // How many values the open section holds that nobody has saved, on top of the event's own fields.
  const [edits, setEdits] = useState(0);
  const onEdits = useCallback((change) => setEdits((count) => count + change), []);
  const typing = dirty || edits > 0;
  const { leave, dialog } = useUnsavedGuard(typing);
  const dialogOpen = useDialogOpen();
  // Everything the person does that puts the open section away asks first when something in it isn't saved.
  const putAway = (next) => leave(() => {
    if (dirty) onRevert();
    next();
  });
  const exitTo = (section) => putAway(() => onExit(section));

  const open = (section, byPerson) => {
    if (byPerson && !shown) opener.current = document.activeElement;
    setShown({ section, byPerson });
    setPicking("");
    // Someone typing on a phone isn't pulled away from it.
    if (byPerson || !chat.current?.contains(document.activeElement)) setPane("page");
  };
  const canOpen = (section) => Boolean(SECTIONS[section] || findScreen(section)?.full);
  const openSection = (section) => {
    if (section === shown?.section) return setPane("page");
    return putAway(() => (canOpen(section) ? open(section, true) : onExit(section)));
  };
  const closeSection = () => putAway(() => {
    (opener.current?.isConnected ? opener.current : page.current)?.focus({ preventScroll: true });
    opener.current = null;
    setShown(null);
  });

  const startPicking = () => putAway(() => {
    setShown(null);
    setPane("page");
    setPicking("on");
  });
  const stopPicking = useCallback(() => setPicking(""), []);
  const onPick = useCallback(async ({ report, picture }) => {
    // Where chat and page take turns on screen, the page stays until its picture is taken.
    const hidden = !chat.current?.offsetParent;
    setPicking(hidden ? "adding" : "");
    if (hidden) await picture;
    flushSync(() => {
      if (hidden) setPicking("");
      setPane("chat");
    });
    composer.current?.pick(describePick(report), picture);
  }, []);
  useEffect(() => {
    if (picking !== "on") return undefined;
    // Before the message box hears it, where Esc stops the reply.
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setPicking("");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picking]);

  // True or false for whether the part is on the page; null when the page isn't on screen at all.
  const showSection = async (section) => {
    const part = findScreen(section)?.part;
    return part ? preview.current?.show(part) : false;
  };

  const shownDevice = isMobile ? "sm" : device;
  // Turns the preview to the page the assistant wants to look at, and says whether that is the phone one.
  const turnTo = (screen) => {
    const phone = screen ? screen === "phone" : shownDevice === "sm";
    if (!isMobile && phone !== (shownDevice === "sm")) setDevice(phone ? "sm" : "lg");
    return phone;
  };
  const hooks = {
    // On a phone everyone sees the phone page, so there it says nothing about what they mean.
    seeing: () => (shownDevice === "sm" && !isMobile ? "They are looking at the phone page in the preview." : undefined),
    mark: () => saves.current,
    onVersion: versionsChanged,
    onRow: async (row, mark) => onFollow((mark !== saves.current && (await getEvent(row.id))) || normalizeEvent(row)),
    openScreen: async (section) => {
      const screen = findScreen(section);
      if (!screen) return { content: "There is no section with that name.", is_error: true };
      if (section !== shown?.section && (typing || (shown && dialogOpen))) {
        return { content: `They are still editing ${findScreen(shown?.section)?.label || "another section"} and haven't saved, so ${screen.label} wasn't opened. Tell them they can open it from Edit when they're done.`, is_error: true };
      }
      open(section, false);
      return { content: `${screen.label} is open for them. They can edit it there while you talk.` };
    },
    lookAtPage: async ({ screen, section = "top" }) => {
      if (screen === "computer" && isMobile) return ONLY_PHONE;
      const report = await preview.current?.look(partOf(section), turnTo(screen));
      return report ? { content: describePage(report) } : OUT_OF_VIEW;
    },
    takePictures: async ({ screen, sections }) => {
      if (screen === "computer" && isMobile) return ONLY_PHONE;
      const phone = turnTo(screen);
      const taken = await preview.current?.shoot(sections.map(partOf), phone);
      return taken ? describePictures(taken, phone ? "phone" : "computer") : OUT_OF_VIEW;
    },
    showSection: async (section) => {
      const found = await showSection(section);
      return { content: found ? "It's in view on the page preview." : found === null ? "The page isn't on their screen right now, so nothing scrolled. They can switch to Page to see it." : NOT_ON_PAGE };
    },
  };
  const { chats, list, runner, state } = useBuilder(form.id, hooks);
  const organizationId = state.organizationId;
  // The list of chats in place of the open one: false, true, or `{ rename }` with the chat to rename.
  const [browsing, setBrowsing] = useState(false);
  const elsewhere = Object.entries(list.open).some(([id, chat]) => id !== state.sessionId && chat.status === "waiting");

  const edited = () => {
    saves.current += 1;
    chats.note(`The organizer edited ${findScreen(shown?.section)?.label || "the event"} by hand.`);
  };
  // While the assistant works, what is on screen can be a moment behind what is saved.
  const readStored = async () => (chats.working() && (await getEvent(form.id))) || form;

  const takeBack = async (run, quiet) => {
    try {
      const outcome = await run();
      if (!outcome) return;
      for (const item of outcome.skipped || []) toast.error(`${item.title} wasn't undone. ${item.reason}`);
      if (outcome.undone.length && !quiet) toast.success(outcome.skipped?.length ? "The rest was undone." : "Changes undone.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const undo = (turnId, changeId) => takeBack(() => runner.undo(turnId, changeId));
  const rerun = () => takeBack(() => runner.rerun(), true);

  const rate = (turnId, rating) => runner.rate(turnId, rating).catch((error) => toast.error(error.message));
  const newChat = (modelId) => {
    chats.start({ modelId });
    setBrowsing(false);
  };
  // Up to one reply, or all of it.
  const duplicate = async (position) => {
    try {
      await chats.copy(state.sessionId, { title: `${titleOf(state)} (copy)`, position });
    } catch (error) {
      toast.error(error.message);
    }
  };
  const copyChat = async () => {
    if (await copyText(chatText(state.turns))) toast.success("Chat copied.");
  };

  // Credits are bought in another tab, so look again when the person comes back.
  const waitingForCredits = state.problem?.code === "no_credits" || state.credits?.left < 1;
  useEffect(() => {
    if (!waitingForCredits) return undefined;
    const check = () => document.visibilityState === "visible" && runner.refresh();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [runner, waitingForCredits]);

  const [publishing, setPublishing] = useState(false);
  // An open section is put away first, so what is published is what was saved.
  const publish = () => putAway(() => {
    setShown(null);
    setPublishing(true);
  });

  // What a version is being named for: { ask, turnId } for one reply, { ask } for the event as it is on screen.
  const [keeping, setKeeping] = useState(null);
  const keepNow = () => setKeeping({ ask: { title: "Save as Version", description: "Keeps the event as it is now, so you can go back to it. The event itself stays as it is.", action: "Save Version" } });
  const keepReply = ({ turnId }) => {
    const later = changesAfter(state.turns, turnId).length;
    const without = later ? ` It leaves out ${later === 1 ? "the change" : `the ${later} changes`} this chat made after that.` : "";
    setKeeping({ turnId, ask: { title: "Save as Version", description: `Keeps the event as it was after this reply.${without} The event itself stays as it is.`, action: "Save Version" } });
  };
  const keepVersion = async (at) => {
    try {
      const saved = await runner.keepVersion(at);
      versionsChanged();
      toast.success(`Kept as Version ${saved.number}.`, saved.skipped.length ? { description: `Changed again since, so it's in there as it is now: ${saved.skipped.join(", ")}.` } : undefined);
      return saved;
    } catch (error) {
      toast.error(error.message);
      return null;
    }
  };
  const keep = async (name) => {
    if (keeping.turnId) return Boolean(await keepVersion({ turnId: keeping.turnId, name }));
    const saved = await saveVersion(form.id, { name, ...pending() });
    if (!saved?.id) {
      toast.error(saved?.absent ? "Versions aren't available yet." : "Couldn't save the version. Try again.");
      return false;
    }
    versionsChanged();
    toast.success(`Kept as Version ${saved.number}.`);
    return true;
  };

  const showChange = async (change) => {
    if (onPhone(change)) setDevice("sm");
    // On a phone the page has to be on screen before it can scroll.
    flushSync(() => setPane("page"));
    if (!(await showSection(change.section))) openSection(change.section);
  };

  return (
    <div ref={screen} className="group/builder absolute inset-0 flex min-h-0 flex-col overflow-hidden bg-background">
      <div className="border-b border-border px-3 py-2 lg:hidden">
        <SegmentedTabs tabs={panes(pane === "page" && Boolean(state.question || state.problem || elsewhere))} value={pane} onChange={(next) => {
          setPane(next);
          setPicking("");
        }} fullWidth />
      </div>
      <div className="flex min-h-0 flex-1">
        <section ref={chat} aria-label="Chat" style={{ "--chat-width": `${width}px` }} className={cn("min-h-0 w-full min-w-0 flex-col lg:flex lg:w-(--chat-width) lg:shrink-0", pane === "chat" ? "flex" : "hidden")}>
          <ChatHeader state={state} keepsChats={list.keepsChats} browsing={Boolean(browsing)} elsewhere={elsewhere} onBack={() => exitTo("overview")} onBrowse={(next) => {
            setBrowsing(next);
            setPicking("");
          }} onNew={newChat}
            onRename={() => setBrowsing({ rename: state.sessionId })} onCopyText={copyChat} onDuplicate={() => duplicate()} onVersions={() => openSection("versions")} onEffort={runner?.setEffort} />
          {browsing ? <ChatList chats={chats} list={list} currentId={state.sessionId} renameFirst={browsing.rename} onClose={() => setBrowsing(false)} /> : (
            <Chat key={list.shown} composer={composer} picking={picking === "on"} onSelect={picking ? stopPicking : startPicking} state={state} runner={runner} event={form} organizationId={organizationId} onShow={showChange} onEdit={openSection} onUndo={undo} onPublish={publish} onRate={rate}
              onBranch={list.keepsChats ? (turn) => duplicate(turn.position) : undefined} onRerun={rerun} onKeep={(at) => (at.partId ? keepVersion(at) : keepReply(at))} onRestart={() => chats.start({ items: runner.takeUnsent() })} />
          )}
        </section>
        <Divider width={width} chat={chat} onChange={setWidth} onDragging={setDragging} />
        <section ref={page} tabIndex={-1} aria-label="Event page" className={cn("outline-none min-h-0 min-w-0 flex-1 flex-col lg:flex", pane === "page" ? "flex" : "hidden")}>
          {picking ? <PickHeader device={shownDevice} onDevice={setDevice} adding={picking === "adding"} onCancel={stopPicking} /> : <PreviewHeader event={form} device={shownDevice} onBack={() => exitTo("overview")} onDevice={setDevice} onEdit={openSection} onKeep={keepNow} onPublish={publish} onShare={() => openSharedPage(form.id, { unsaved: dirty }).then((ok) => ok && versionsChanged())} onViewLive={onViewLive} />}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <PreviewPane ref={preview} event={form} device={shownDevice} onEdit={(part) => openSection(editorFor(part))} picking={picking === "on"} onPick={onPick} onUnpick={stopPicking} />
            {shown ? (
              <SectionWindow section={shown.section} byPerson={shown.byPerson} event={form} dirty={dirty} saving={saving} onRead={readStored} onEdits={onEdits} onDragging={setDragging}
                onPatch={onPatch} onCommit={async (partial) => {
                  const ok = await onCommit(partial);
                  if (ok) edited();
                  return ok;
                }} onSave={async () => {
                  if (await onSave()) edited();
                }} onReload={(saved) => {
                  onReload(saved);
                  edited();
                }} onSaved={edited}
                onNavigate={openSection} onFull={exitTo} onViewLive={onViewLive} onDiscard={onDiscard} onClose={closeSection} />
            ) : null}
          </div>
        </section>
      </div>
      <PublishDialog open={publishing} event={form} onClose={() => setPublishing(false)}
        onReload={(saved) => {
          saves.current += 1;
          onReload(saved);
        }}
        onCommit={onCommit}
        onCheck={() => {
          setPublishing(false);
          openSection("draftcheck");
        }}
        onVersions={() => {
          setPublishing(false);
          openSection("versions");
        }}
        onDone={() => {
          saves.current += 1;
          chats.note("The organizer published the event, so it is live now.");
          setPublishing(false);
        }} />
      <NameDialog ask={keeping?.ask} hint="Optional. It gets a number either way." onSubmit={keep} onClose={() => setKeeping(null)} />
      {dialog}
    </div>
  );
}
