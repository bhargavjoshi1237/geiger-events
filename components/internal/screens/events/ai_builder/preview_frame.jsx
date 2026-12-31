"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@geiger/ui/button";
import { listenTo, partIds, postTo } from "@/lib/ai_builder/frame";
import { measurePage } from "@/lib/ai_builder/look";
import { defaultPageDesign } from "../page_design";
import { EventPublicPageContent } from "../public_page/page_content";

const FLASH_MS = 1600;
// A change that comes with "show me" needs a moment to be drawn first.
const FIND_TRIES = 8;
const FIND_MS = 100;
// A page that just changed, or changed size, needs a moment before it is measured.
const SETTLE_MS = 350;

function sectionAt(target, parts) {
  let el = target instanceof Element ? target.closest("[id]") : null;
  while (el && !parts.has(el.id)) el = el.parentElement?.closest("[id]") ?? null;
  return el;
}

const boxOf = (el) => {
  const { top, left, width, height } = el.getBoundingClientRect();
  return { top, left, width, height };
};

// Outlines the section under the pointer and offers to edit it, without getting in the way of the page itself.
function SectionMarker({ mark, onEdit }) {
  if (!mark) return null;
  const { top, left, width, height } = mark.box;
  return (
    <div className="pointer-events-none fixed z-40 rounded-lg ring-1 ring-ring" style={{ top: top - 6, left: left - 6, width: width + 12, height: height + 12 }}>
      {onEdit ? (
        <Button size="xs" variant="outline" data-edit-section className="pointer-events-auto absolute right-2 top-2 bg-background shadow-sm" onClick={onEdit}>
          Edit
        </Button>
      ) : null}
    </div>
  );
}

// Runs inside the preview's own window: draws the event the builder sends and reports which section to edit.
export function PreviewFrame() {
  const [event, setEvent] = useState(null);
  const [mark, setMark] = useState(null);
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
    const look = async ({ request, part, phone }) => {
      const sized = () => window.matchMedia("(max-width: 767px)").matches === phone;
      for (let i = 0; !sized() && i < FIND_TRIES; i += 1) await new Promise((next) => setTimeout(next, FIND_MS));
      await new Promise((next) => setTimeout(next, SETTLE_MS));
      postTo(window.parent, { type: "looked", request, report: sized() ? measurePage(document, current.current, part) : null });
    };
    const stop = listenTo(() => window.parent, (message) => {
      if (message.type === "event") setEvent(message.event);
      if (message.type === "show") show(message);
      if (message.type === "look") look(message);
    });
    postTo(window.parent, { type: "ready" });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);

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
      <SectionMarker mark={mark} onEdit={mark && !mark.flash ? () => postTo(window.parent, { type: "edit", part: parts.get(mark.el.id) }) : null} />
    </div>
  );
}
