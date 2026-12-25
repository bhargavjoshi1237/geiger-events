"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, Info, Minus, Plus, RotateCcw, Users } from "lucide-react";
import { useTheme } from "next-themes";

import { LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { DEFAULT_INK, readInk, viewTones } from "@/components/internal/shared/venue_chart_storefront";
import { aspectRatio } from "@/lib/seating/geometry";
import { sectionTitle } from "@/lib/seating/seat_labels";
import { buildSeatView } from "@/lib/seating/seat_view";
import { cn } from "@/lib/utils";

// Roughly what a buyer would see from a seat they've chosen, over the seat map. The organiser switches it on in the event's Seating settings.

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <LogoLoading size={40} aria-label="Preparing the view" />
  </div>
);
const SeatViewScene = dynamic(() => import("./seat_view_scene"), { ssr: false, loading: Loading });

let webgl = null;
function supportsWebgl() {
  if (webgl === null) {
    try {
      const canvas = document.createElement("canvas");
      webgl = Boolean(canvas.getContext("webgl2"));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}
const never = () => () => {};
// Whether this browser can draw the view at all, so nobody is offered one that won't open.
export const useCanViewSeats = () => useSyncExternalStore(never, supportsWebgl, () => false);

class SceneBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("[seat_view.scene]", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <p className="flex h-full items-center justify-center px-6 text-center text-sm text-text-secondary">The view couldn&apos;t start in this browser.</p>;
  }
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";
const TOOL = cn("flex h-9 w-9 items-center justify-center text-text-secondary transition-colors hover:bg-surface-hover hover:text-foreground", FOCUS);

// Where the seat is, and which way it looks.
function Plan({ picture, from, to }) {
  const line = { vectorEffect: "non-scaling-stroke" };
  return (
    <svg
      viewBox={picture.box}
      aria-hidden="true"
      className="pointer-events-none absolute bottom-3 left-3 h-16 w-20 rounded-lg border border-border bg-surface-card p-1.5 sm:h-24 sm:w-32"
    >
      <path d={picture.hall} className="fill-foreground/5" />
      <path d={[...picture.pathById.values()].join("")} className="fill-foreground/20" />
      <path d={picture.stage} className="fill-foreground/60" />
      <path d={`M${from.join(" ")}L${to.join(" ")}`} fill="none" strokeWidth="1.5" className="stroke-primary" {...line} />
      <circle cx={from[0]} cy={from[1]} r={picture.bounds.width / 36} className="fill-primary" />
    </svg>
  );
}

const nameOf = (seat, names) => `${sectionTitle(names.get(seat.sectionId) || "")} · Row ${seat.rowLabel} · Seat ${seat.seatLabel}`;

// `seats` are the ones the buyer chose and `seat` the one being looked from; `venue` is what getEventSeating read.
export function SeatView({ venue, picture, focus, seats, seat, onSeat, onClose, className }) {
  const root = useRef(null);
  const back = useRef(null);
  const controls = useRef(null);
  const [crowd, setCrowd] = useState(true);

  const view = useMemo(() => buildSeatView({ ...venue, focus }), [venue, focus]);
  const names = useMemo(() => new Map(venue.sections.map((section) => [section.id, section.name])), [venue]);

  // The theme's class lands on the page just after this renders, so its colours are read a frame later.
  const { resolvedTheme } = useTheme();
  const [ink, setInk] = useState(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setInk(root.current ? readInk(root.current) : DEFAULT_INK));
    return () => cancelAnimationFrame(frame);
  }, [resolvedTheme]);
  const tones = useMemo(() => (ink ? viewTones(ink) : null), [ink]);

  // Escape closes the view, not the checkout it's in, which listens on the document.
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    const onKey = (event) => {
      // An open menu closes first.
      if (event.key !== "Escape" || document.querySelector('[role="listbox"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const name = nameOf(seat, names);
  const ready = view?.chairs.indexById.has(seat.id);

  return (
    <section ref={root} aria-label="View from your seat" className={cn("flex min-h-0 flex-col bg-background text-foreground", className)}>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface-card px-3">
        <button
          ref={back}
          type="button"
          onClick={onClose}
          aria-label="Back to the seat map"
          title="Back to the seat map"
          className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-strong transition-colors hover:bg-surface-hover", FOCUS)}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        {seats.length > 1 ? (
          <Select value={seat.id} onValueChange={onSeat}>
            <SelectTrigger size="sm" aria-label="Seat to look from" className="min-w-0 max-w-full tabular-nums">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {seats.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {nameOf(option, names)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <h3 className="min-w-0 truncate text-sm font-medium tabular-nums">{name}</h3>
        )}
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!ready ? (
          <p className="flex h-full items-center justify-center px-6 text-center text-sm text-text-secondary">There&apos;s no view for this seat yet.</p>
        ) : tones ? (
          <SceneBoundary>
            <SeatViewScene
              view={view}
              seatId={seat.id}
              tones={tones}
              crowd={crowd}
              controls={controls}
              label={`View of ${view.label} from ${name}. Drag or use the arrow keys to look round.`}
            />
            <Plan picture={picture} from={[seat.x * aspectRatio(venue.aspect), seat.y]} to={view.origin} />
            <div className="absolute bottom-3 right-3 flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface-card">
              <button
                type="button"
                aria-pressed={crowd}
                aria-label="Show the crowd"
                title={crowd ? "Hide the crowd" : "Show the crowd"}
                onClick={() => setCrowd(!crowd)}
                className={cn(TOOL, crowd && "bg-surface-active text-foreground")}
              >
                <Users className="h-4 w-4" />
              </button>
              <button type="button" aria-label={`Look at ${view.label}`} title={`Look at ${view.label}`} onClick={() => controls.current?.reset()} className={TOOL}>
                <RotateCcw className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Zoom in" onClick={() => controls.current?.zoom(1.35)} className={TOOL}>
                <Plus className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Zoom out" onClick={() => controls.current?.zoom(1 / 1.35)} className={TOOL}>
                <Minus className="h-4 w-4" />
              </button>
            </div>
          </SceneBoundary>
        ) : (
          <Loading />
        )}
      </div>

      <p className="flex shrink-0 items-start gap-2 border-t border-border bg-surface-card px-4 py-2.5 text-xs text-text-secondary">
        <Info className="mt-px h-3.5 w-3.5 shrink-0" />
        For demonstration only, not a real photo. The actual view from this seat may be different.
      </p>
    </section>
  );
}
