"use client";

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";

import { LogoLoading } from "@geiger/ui";
import { listenTo, postTo } from "@/lib/ai_builder/frame";
import { BREAKPOINTS } from "@/lib/events/page_tree";
import { cn } from "@/lib/utils";
import { useFitZoom } from "../builder/use_fit_zoom";

const ANSWER_MS = 1500;
const widthOf = (device) => BREAKPOINTS.find((item) => item.key === device).width;

// The event page as visitors get it, in a frame that follows every change. `ref.show(part)` scrolls to a section and says whether it's there; null when the page itself is out of view.
export function PreviewPane({ ref, event, device, onEdit, still }) {
  const frame = useRef(null);
  const waiting = useRef(new Map());
  const [ready, setReady] = useState(false);
  const width = widthOf(device);
  const { attach, fit } = useFitZoom(width, 0);

  useEffect(() => listenTo(() => frame.current?.contentWindow, (message) => {
    if (message.type === "ready") setReady(true);
    if (message.type === "edit") onEdit(message.part);
    if (message.type === "shown") waiting.current.get(message.request)?.(message.found);
  }), [onEdit]);

  useEffect(() => {
    if (ready) postTo(frame.current?.contentWindow, { type: "event", event });
  }, [ready, event]);

  useImperativeHandle(ref, () => ({
    show: (part) => new Promise((resolve) => {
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
      setTimeout(() => settle(false), ANSWER_MS);
      postTo(frame.current?.contentWindow, { type: "show", request, part });
    }),
  }), []);

  return (
    <div className="min-h-0 flex-1 bg-surface-strong p-3 sm:p-4">
      <div ref={attach} className="relative flex h-full justify-center overflow-hidden">
        <div className="h-full overflow-hidden rounded-xl border border-border bg-background shadow-sm" style={{ width: width * fit }}>
          <iframe ref={frame} title="Event page preview" src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/preview`}
            className={cn("block border-0", (still || !ready) && "pointer-events-none")}
            style={{ width, height: `${100 / fit}%`, transform: fit === 1 ? undefined : `scale(${fit})`, transformOrigin: "top left" }} />
        </div>
        {ready ? null : <div className="absolute inset-0 flex items-center justify-center"><LogoLoading size={48} aria-label="Loading preview" /></div>}
      </div>
    </div>
  );
}
