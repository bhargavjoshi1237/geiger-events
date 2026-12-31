"use client";

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";

import { LogoLoading } from "@geiger/ui";
import { listenTo, postTo } from "@/lib/ai_builder/frame";
import { BREAKPOINTS } from "@/lib/events/page_tree";
import { cn } from "@/lib/utils";
import { useFitZoom } from "../builder/use_fit_zoom";

const ANSWER_MS = { show: 1500, look: 4000 };
// A narrower room than this is a phone or a small window, where the page takes all of it.
const SMALL_PX = 640;
const widthOf = (device) => BREAKPOINTS.find((item) => item.key === device).width;

// How wide the page is drawn: as wide as the room for a computer, and phone sized for a phone.
export function pageWidth(device, room) {
  if (device === "lg") return Math.max(widthOf(device), room);
  return room && room < SMALL_PX ? room : widthOf(device);
}

// The event page as visitors get it, in a frame that follows every change. `ref.show(part)` scrolls to a section and says whether it's there, and `ref.look(part, phone)` gives back its measurements; both are null when the page itself is out of view.
export function PreviewPane({ ref, event, device, onEdit, still }) {
  const frame = useRef(null);
  const waiting = useRef(new Map());
  const [ready, setReady] = useState(false);
  const { attach, available } = useFitZoom(widthOf(device), 0);
  const width = pageWidth(device, available);
  const fit = available ? Math.min(1, available / width) : 1;
  const whole = !available || width * fit >= available - 1;

  useEffect(() => listenTo(() => frame.current?.contentWindow, (message) => {
    if (message.type === "ready") setReady(true);
    if (message.type === "edit") onEdit(message.part);
    if (message.type === "shown") waiting.current.get(message.request)?.(message.found);
    if (message.type === "looked") waiting.current.get(message.request)?.(message.report);
  }), [onEdit]);

  useEffect(() => {
    if (ready) postTo(frame.current?.contentWindow, { type: "event", event });
  }, [ready, event]);

  useImperativeHandle(ref, () => {
    const ask = (type, body) => new Promise((resolve) => {
      if (!frame.current?.offsetParent) {
        resolve(null);
        return;
      }
      const request = crypto.randomUUID();
      const settle = (found) => {
        waiting.current.delete(request);
        resolve(found);
      };
      waiting.current.set(request, settle);
      setTimeout(() => settle(type === "show" ? false : null), ANSWER_MS[type]);
      postTo(frame.current?.contentWindow, { type, request, ...body });
    });
    return { show: (part) => ask("show", { part }), look: (part, phone) => ask("look", { part, phone }) };
  }, []);

  return (
    <div className="min-h-0 flex-1 bg-surface-strong">
      <div ref={attach} className="relative flex h-full justify-center overflow-hidden">
        <div className={cn("h-full shrink-0 overflow-hidden bg-background", !whole && "border-x border-border")} style={{ width: width * fit }}>
          <iframe ref={frame} title="Event page preview" src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/preview`}
            className={cn("block border-0", (still || !ready) && "pointer-events-none")}
            style={{ width, height: `${100 / fit}%`, transform: fit === 1 ? undefined : `scale(${fit})`, transformOrigin: "top left" }} />
        </div>
        {ready ? null : <div className="absolute inset-0 flex items-center justify-center"><LogoLoading size={48} aria-label="Loading preview" /></div>}
      </div>
    </div>
  );
}
