"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@geiger/ui/button";
import { listenTo, partIds, postTo } from "@/lib/ai_builder/frame";
import { measurePage } from "@/lib/ai_builder/look";
import { componentAt, measurePick, sectionAt } from "@/lib/ai_builder/pick";
import { takePicture, takePictures } from "@/lib/ai_builder/shoot";
import { cn } from "@/lib/utils";
import { defaultPageDesign } from "../page_design";
import { EventPublicPageContent } from "../public_page/page_content";

const FLASH_MS = 1600;
// A change that comes with "show me" needs a moment to be drawn first.
const FIND_TRIES = 8;
const FIND_MS = 100;
// A page that just changed, or changed size, needs a moment before it is measured.
const SETTLE_MS = 350;

const boxOf = (el) => {
  const { top, left, width, height } = el.getBoundingClientRect();
  return { top, left, width, height };
};

const BUTTON_PX = 24;

// Outlines the section under the pointer, without getting in the way of the page itself. Its button stays in view while the top of a long section is scrolled away.
function SectionMarker({ mark, children }) {
  if (!mark) return null;
  const { top, left, width, height } = mark.box;
  const down = Math.max(8, Math.min(14 - top, height - BUTTON_PX));
  return (
    <div className="pointer-events-none fixed z-40 rounded-lg ring-1 ring-ring" style={{ top: top - 6, left: left - 6, width: width + 12, height: height + 12 }}>
      {children ? <div className="absolute right-2" style={{ top: down }}>{children}</div> : null}
    </div>
  );
}

const MARKER_BUTTON = "pointer-events-auto bg-background shadow-sm";

// Lies over the whole page while the person chooses a part of it, so nothing on the page reacts. The wheel still scrolls it.
function Picker({ parts, onPick }) {
  const [over, setOver] = useState(null);
  const at = useRef(null);
  const cover = useRef(null);

  // An open window on the page closes at a press outside it, and it may be what they want to point at.
  useEffect(() => {
    const el = cover.current;
    const keep = (e) => e.stopPropagation();
    el.addEventListener("pointerdown", keep);
    return () => el.removeEventListener("pointerdown", keep);
  }, []);

  const find = ({ x, y, whole }) => {
    const target = document.elementsFromPoint(x, y).find((el) => !el.closest("[data-picker]"));
    const section = sectionAt(target, parts);
    const el = whole ? section : componentAt(target, section, parts);
    return el ? { el, section } : null;
  };
  const follow = (e) => {
    at.current = { x: e.clientX, y: e.clientY, whole: Boolean(e.target.closest("[data-whole]")) };
    const found = find(at.current);
    setOver(found && { ...found, box: boxOf(found.el), around: found.section && boxOf(found.section) });
  };
  useEffect(() => {
    const again = () => at.current && setOver((prev) => {
      if (!prev?.el.isConnected) return null;
      return { ...prev, box: boxOf(prev.el), around: prev.section && boxOf(prev.section) };
    });
    window.addEventListener("scroll", again, { passive: true });
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again);
      window.removeEventListener("resize", again);
    };
  }, []);

  const pick = (e) => {
    const found = find({ x: e.clientX, y: e.clientY, whole: Boolean(e.target.closest("[data-whole]")) });
    if (found) onPick(found.el, found.section);
  };
  const { box } = over ?? {};
  return (
    <div ref={cover} data-picker className="pointer-events-auto fixed inset-0 z-[2147483647] cursor-crosshair" onPointerMove={follow} onPointerLeave={() => setOver(null)} onClick={pick}>
      {over?.section ? (
        <SectionMarker mark={{ box: over.around }}>
          <Button size="xs" variant="outline" data-whole className={cn(MARKER_BUTTON, "cursor-pointer")}>Whole Section</Button>
        </SectionMarker>
      ) : null}
      {box ? <div className="pointer-events-none fixed rounded-md ring-2 ring-foreground ring-offset-2 ring-offset-background" style={{ top: box.top - 2, left: box.left - 2, width: box.width + 4, height: box.height + 4 }} /> : null}
    </div>
  );
}

// Runs inside the preview's own window: draws the event the builder sends and reports which section to edit.
export function PreviewFrame() {
  const [event, setEvent] = useState(null);
  const [mark, setMark] = useState(null);
  const [picking, setPicking] = useState(false);
  // Pictures are taken one after the other, because each one readies the page for itself.
  const drawing = useRef(Promise.resolve());
  const draw = useCallback((run) => {
    drawing.current = drawing.current.then(() => import("modern-screenshot")).then(({ domToSvg }) => run(domToSvg)).catch((error) => console.error("[preview.shoot]", error));
    return drawing.current;
  }, []);
  const design = useMemo(() => event?.pageDesign || defaultPageDesign(), [event]);
  const parts = useMemo(() => partIds(design), [design]);
  const current = useRef(parts);
  useEffect(() => {
    current.current = parts;
  }, [parts]);

  useEffect(() => {
    let timer;
    const find = (part) => {
      const id = [...current.current].find(([key, type]) => type === part && document.getElementById(key))?.[0];
      const el = id ? document.getElementById(id) : null;
      return el && (part === "top" || el.offsetHeight > 0) ? el : null;
    };
    const show = async ({ request, part }) => {
      let el = find(part);
      for (let i = 0; !el && i < FIND_TRIES; i += 1) {
        await new Promise((next) => setTimeout(next, FIND_MS));
        el = find(part);
      }
      postTo(window.parent, { type: "shown", request, found: Boolean(el) });
      if (!el) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (part === "top") window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
      else el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      clearTimeout(timer);
      if (part !== "top") timer = setTimeout(() => setMark({ el, box: boxOf(el), flash: true }), calm ? 0 : 450);
    };
    const settled = async (phone) => {
      const sized = () => window.matchMedia("(max-width: 767px)").matches === phone;
      for (let i = 0; !sized() && i < FIND_TRIES; i += 1) await new Promise((next) => setTimeout(next, FIND_MS));
      await new Promise((next) => setTimeout(next, SETTLE_MS));
      return sized();
    };
    const look = async ({ request, part, phone }) => {
      const report = (await settled(phone)) ? measurePage(document, current.current, part) : null;
      postTo(window.parent, { type: "looked", request, report });
    };
    const shoot = async ({ request, wanted, phone }) => {
      setMark(null);
      const taken = (await settled(phone)) && await draw((copy) => takePictures(document, current.current, wanted, copy));
      postTo(window.parent, { type: "shot", request, taken: taken || null });
    };
    const stop = listenTo(() => window.parent, (message) => {
      if (message.type === "event") setEvent(message.event);
      if (message.type === "show") show(message);
      if (message.type === "look") look(message);
      if (message.type === "shoot") shoot(message);
      if (message.type === "pick") {
        if (message.on) setMark(null);
        setPicking(message.on);
      }
    });
    postTo(window.parent, { type: "ready" });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [draw]);

  useEffect(() => {
    if (!picking) return undefined;
    const onKey = (e) => e.key === "Escape" && postTo(window.parent, { type: "unpick" });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);

  // The words go at once, and the picture follows when it's ready.
  const onPick = async (el, section) => {
    const request = crypto.randomUUID();
    setPicking(false);
    postTo(window.parent, { type: "picked", request, report: measurePick(document, parts, el, section) });
    setMark({ el, box: boxOf(el), flash: true });
    postTo(window.parent, { type: "pictured", request, picture: (await draw((copy) => takePicture(document, parts, el, copy))) ?? null });
  };

  useEffect(() => {
    if (!mark?.flash) return undefined;
    const timer = setTimeout(() => setMark(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [mark]);

  useEffect(() => {
    const follow = () => setMark((prev) => (prev?.el.isConnected ? { ...prev, box: boxOf(prev.el) } : null));
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
    };
  }, []);

  const onHover = (e) => {
    if (e.pointerType !== "mouse" || e.target.closest?.("[data-edit-section]")) return;
    const el = sectionAt(e.target, parts);
    setMark((prev) => (prev?.el === el && !prev?.flash ? prev : el ? { el, box: boxOf(el) } : null));
  };

  // A link to another page would replace the preview, so only links within the page and new tabs work.
  const onClick = (e) => {
    const link = e.target.closest?.("a[href]");
    if (link && link.target !== "_blank" && !link.getAttribute("href").startsWith("#")) e.preventDefault();
  };

  // A file dropped here would open in place of the page.
  useEffect(() => {
    const refuse = (e) => e.preventDefault();
    window.addEventListener("dragover", refuse);
    window.addEventListener("drop", refuse);
    return () => {
      window.removeEventListener("dragover", refuse);
      window.removeEventListener("drop", refuse);
    };
  }, []);

  if (!event) return <div className="min-h-screen bg-background" />;

  return (
    <div className="min-h-screen bg-background text-foreground" onPointerOver={onHover} onPointerLeave={() => setMark(null)} onClickCapture={onClick}>
      <EventPublicPageContent key={event.id} event={event} design={design} />
      <SectionMarker mark={mark}>
        {mark && !mark.flash ? <Button size="xs" variant="outline" data-edit-section className={MARKER_BUTTON} onClick={() => postTo(window.parent, { type: "edit", part: parts.get(mark.el.id) })}>Edit</Button> : null}
      </SectionMarker>
      {picking ? <Picker parts={parts} onPick={onPick} /> : null}
    </div>
  );
}
