"use client";

import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from "react";

import { VenueChart } from "@/components/internal/shared/venue_chart";
import { measureSeatPitch, seatOpacity } from "@/lib/seating/viewport";
import { isStanding } from "@/lib/seating/zones";
import { cn } from "@/lib/utils";

// A hand that slips a pixel or two is still clicking.
const SLOP = 5;

const within = (n, low, high) => Math.min(Math.max(n, low), high);

// The venue on a canvas, with clicking and box dragging. `onSection` returns true when it handled the click; otherwise the map zooms to the section.
export const SeatMap = forwardRef(function SeatMap(
  { live, index, tool, stateOf, colorOf, labelOf, sectionMeta, colorBySectionId, onSeat, onSection, onBox, className },
  ref,
) {
  const chartRef = useRef(null);
  const gesture = useRef(null);
  const boxed = useRef(false);
  const shift = useRef(false);
  const chairsShown = useRef(false);
  const [box, setBox] = useState(null);

  const pitch = useMemo(() => measureSeatPitch(live.seats, live.aspect), [live]);
  const selecting = tool === "select";

  const zoomTo = useCallback((seats) => {
    if (seats?.length) chartRef.current?.focusSeats(seats);
  }, []);
  // Seats in one section are zoomed to; ones all over the venue are shown as a whole, where their sections light up.
  const show = useCallback((seats) => {
    if (new Set(seats.map((seat) => seat.sectionId)).size > 1) chartRef.current?.fit();
    else zoomTo(seats);
  }, [zoomTo]);
  useImperativeHandle(ref, () => ({ zoomTo, show }), [zoomTo, show]);

  const onViewChange = useCallback((view) => {
    chairsShown.current = seatOpacity(view.spanY) > 0.4;
  }, []);

  const clickSection = (section) => {
    // Up close, a click between two chairs is a near miss, not a choice of the whole section.
    if (chairsShown.current) return true;
    if (isStanding(section)) return false;
    if (!onSection?.(section, { shift: shift.current })) zoomTo(index.seatsBySection.get(section.id));
    return true;
  };

  const onPointerDown = (e) => {
    boxed.current = false;
    if (!selecting || e.button !== 0 || !e.isPrimary || e.target.closest("button")) return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, drawing: false };
  };

  const onPointerMove = (e) => {
    const start = gesture.current;
    if (!start || e.pointerId !== start.id) return;
    if (!start.drawing) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < SLOP) return;
      start.drawing = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    // A box stops at the map's edge, so it can't choose seats that are out of view.
    const edge = e.currentTarget.getBoundingClientRect();
    start.end = { x: within(e.clientX, edge.left, edge.right), y: within(e.clientY, edge.top, edge.bottom) };
    setBox({
      left: Math.min(start.x, start.end.x) - edge.left,
      top: Math.min(start.y, start.end.y) - edge.top,
      width: Math.abs(start.end.x - start.x),
      height: Math.abs(start.end.y - start.y),
    });
  };

  const onPointerUp = (e) => {
    const start = gesture.current;
    gesture.current = null;
    if (!start?.drawing) return;
    setBox(null);
    // The click that ends a drag isn't a click on a seat.
    boxed.current = true;
    setTimeout(() => {
      boxed.current = false;
    }, 0);
    const seats = chartRef.current?.seatsInBox({ x: start.x, y: start.y }, start.end) || [];
    // Touch has no Shift key, so there a box always adds.
    onBox?.(seats.filter((seat) => index.seatById.has(seat.id)), { add: e.shiftKey || e.pointerType === "touch" });
  };

  const onPointerCancel = () => {
    gesture.current = null;
    setBox(null);
  };

  const onClickCapture = (e) => {
    shift.current = e.shiftKey;
    if (boxed.current) e.stopPropagation();
    boxed.current = false;
  };

  return (
    <div
      role="group"
      aria-label="Seat map"
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-surface-card",
        selecting && "[&_[role=presentation]]:cursor-crosshair!",
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}
    >
      <VenueChart
        ref={chartRef}
        className="h-full"
        sections={live.sections}
        seats={live.seats}
        field={live.field}
        places={live.places}
        aspect={live.aspect}
        seatPitch={pitch}
        panDisabled={selecting}
        seatState={stateOf}
        seatColorOf={colorOf}
        seatLabel={labelOf}
        seatInteractive={() => true}
        sectionMeta={sectionMeta}
        colorBySectionId={colorBySectionId}
        onViewChange={onViewChange}
        onSeatClick={(seat) => onSeat?.(seat, { shift: shift.current })}
        onSectionClick={clickSection}
      />
      {box ? <span aria-hidden="true" className="pointer-events-none absolute z-20 rounded-sm border border-primary bg-primary/10" style={box} /> : null}
    </div>
  );
});
