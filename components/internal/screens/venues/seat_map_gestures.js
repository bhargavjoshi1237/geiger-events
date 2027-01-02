"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { boxBetween, changesNothing, moveTogether, picksChairs, resize, toggle, touches, union } from "./seat_map_picks";

// Pixels the pointer may move before a press counts as a drag: a hand that slips a little is still clicking.
const DRAG_SLOP = 4;

const within = (n, low, high) => Math.min(Math.max(n, low), high);
const idsOf = (list) => list.map((item) => item.id);

// What a press that never moved chooses.
function click(now, press, event) {
  const { one, picked, chosen } = now;
  const chair = one && one.kind !== "ga" ? now.canvasRef.current?.seatAt(event.clientX, event.clientY) : null;
  if (press.type === "floor") {
    if (chair) now.pickChairs([chair.id]);
    else now.pickSections([]);
  } else if (press.type === "box") {
    if (chair) now.pickChairs(toggle(idsOf(chosen), chair.id));
    else if (!press.id) {
      if (!event.shiftKey) now.pickSections([]);
    } else {
      // Up close, a click between two chairs of the chosen section is a near miss, not a choice.
      const nearMiss = press.id === one?.id && now.chairsShown;
      if (!nearMiss) now.pickSections(toggle(idsOf(picked), press.id));
    }
  } else if (press.type === "move") {
    if (press.wasOnly) now.pickChairs(chair ? [chair.id] : []);
    else if (press.wasInGroup) now.pickSections([press.id]);
  }
}

// Chooses what a drawn box covers. `add` keeps what was chosen before.
function chooseInBox(now, press, add) {
  const canvas = now.canvasRef.current;
  const from = canvas.toPercent(press.x, press.y);
  const box = boxBetween(from, canvas.toPercent(press.end.x, press.end.y));
  const { one, picked, chosen, chairsShown, ar } = now;
  const touched = idsOf(now.sections.filter((section) => touches(section, box, ar)));
  if (picksChairs({ one, from, touched, chairsShown, ar })) {
    const chairs = idsOf(canvas.seatsInBox(press, press.end));
    now.pickChairs(add ? union(idsOf(chosen), chairs) : chairs);
  } else if (touched.length || !add) {
    now.pickSections(add ? union(idsOf(picked), touched) : touched);
  }
}

// Pressing, dragging and drawing boxes on the floor. `now` is what the editor has on screen; `cancel` is true when there was a drag to stop.
export function useFloorGestures(now) {
  const press = useRef(null);
  // The latest `now`, for the listeners on the window.
  const live = useRef(now);
  const [box, setBox] = useState(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    live.current = now;
  });

  const stop = useCallback(() => {
    press.current = null;
    setBox(null);
    setDragging(false);
  }, []);

  const cancel = useCallback(() => {
    if (!press.current) return false;
    stop();
    live.current.edits.preview(null);
    return true;
  }, [stop]);

  const onPointerDown = (event) => {
    if (event.button !== 0 || !event.isPrimary || !now.canvasRef.current || event.target.closest("button, [data-place]")) return;
    // Fields save when they're left, so leave the open one before the panel changes.
    document.activeElement?.blur?.();
    const id = event.target.closest("[data-section]")?.dataset.section ?? null;
    const resizing = Boolean(event.target.closest("[data-resize]"));
    const start = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, id, moved: false };

    if (!resizing && (now.selecting || event.shiftKey)) {
      event.preventDefault();
      // The canvas under it would start to pan.
      event.stopPropagation();
      press.current = { ...start, type: "box" };
      return;
    }
    if (!id) {
      press.current = { ...start, type: "floor" };
      return;
    }
    event.preventDefault();
    const inGroup = now.picked.some((section) => section.id === id);
    const moving = inGroup && !resizing ? idsOf(now.picked) : [id];
    press.current = {
      ...start,
      type: resizing ? "resize" : "move",
      wasOnly: now.one?.id === id,
      wasInGroup: inGroup && !now.one,
      sections: now.edits.get().shown.sections.filter((section) => moving.includes(section.id)),
    };
    setDragging(true);
    if (!inGroup) now.pickSections([id]);
  };

  useEffect(() => {
    const onMove = (event) => {
      const held = press.current;
      const { canvasRef, floorRef, edits, ar } = live.current;
      if (held?.pointerId !== event.pointerId || !canvasRef.current) return;
      if (!held.moved) {
        if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < DRAG_SLOP) return;
        held.moved = true;
        // The canvas holds on to the pointer itself while it pans.
        if (held.type !== "floor") floorRef.current?.setPointerCapture?.(held.pointerId);
      }
      if (held.type === "floor") return;
      if (held.type === "box") {
        // A box stops at the floor's edge, so it can't choose what is out of view.
        const edge = floorRef.current.getBoundingClientRect();
        held.end = { x: within(event.clientX, edge.left, edge.right), y: within(event.clientY, edge.top, edge.bottom) };
        const { x: left, y: top, width, height } = boxBetween(held, held.end);
        setBox({ left: left - edge.left, top: top - edge.top, width, height });
        return;
      }
      if (!held.sections.length) return;
      // Deltas go through the canvas so a block tracks the cursor at any zoom.
      const { x, y } = canvasRef.current.toPercentDelta(event.clientX - held.x, event.clientY - held.y);
      held.patches = held.type === "resize" ? resize(held.sections[0], x, y) : moveTogether(held.sections, x, y, ar);
      edits.preview(held.patches);
    };

    const onUp = (event) => {
      const held = press.current;
      if (held?.pointerId !== event.pointerId) return;
      stop();
      const current = live.current;
      if (!current.canvasRef.current) return;
      if (!held.moved) click(current, held, event);
      // Touch has no Shift key, so there a box always adds.
      else if (held.type === "box") chooseInBox(current, held, event.shiftKey || event.pointerType === "touch");
      else if (held.patches) {
        if (changesNothing(held.sections, held.patches)) current.edits.preview(null);
        else current.onDragged(held.type, held.patches);
      }
    };

    const onCancel = (event) => {
      if (press.current?.pointerId === event.pointerId) cancel();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [stop, cancel]);

  return { onPointerDown, box, dragging, cancel };
}

const TYPING =
  "input:not([type='checkbox'], [type='range'], [type='file']), textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='listbox']";

// The editor's keys. They do nothing while someone is typing or a dialog is open.
export function useMapShortcuts(now) {
  const live = useRef(now);

  useEffect(() => {
    live.current = now;
  });

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.altKey || event.target?.closest?.(TYPING)) return;
      if (document.querySelector("[role='dialog'][data-state='open']")) return;
      const { gestures, undo, redo, duplicate, remove, clear } = live.current;
      const mod = event.ctrlKey || event.metaKey;
      const key = String(event.key || "").toLowerCase();

      if (key === "escape") {
        if (!gestures.cancel()) clear();
        return;
      }
      let run = null;
      if (mod && key === "z") run = event.shiftKey ? redo : undo;
      else if (event.ctrlKey && !event.shiftKey && key === "y") run = redo;
      else if (mod && !event.shiftKey && key === "d") run = duplicate;
      else if (!mod && (key === "delete" || key === "backspace")) run = remove;
      if (!run) return;
      event.preventDefault();
      // Holding a key down, or using one in the middle of a drag, does nothing.
      if (!event.repeat && !gestures.dragging) run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
