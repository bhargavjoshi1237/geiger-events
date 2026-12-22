"use client";

import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

let flagged = null;
const listeners = new Set();
const mounted = new Map();

const set = (next) => {
  flagged = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// The message goes away as soon as the person acts on the form again.
const EVENTS = ["input", "pointerdown", "keydown"];
function clear(event) {
  if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
  EVENTS.forEach((type) => document.removeEventListener(type, clear, true));
  set(null);
}

// Points at the field that stopped a save: shows `message` under the <Field> with this label and focuses it. Falls back to a toast when that field isn't on screen.
export function flagField(label, message) {
  if (!mounted.get(label)) {
    toast.error(message);
    return;
  }
  EVENTS.forEach((type) => document.addEventListener(type, clear, true));
  set({ label, message });
}

// Used by Field: the message flagged for this label, if any.
export function useFlaggedError(label) {
  const mine = useSyncExternalStore(
    subscribe,
    () => (flagged && flagged.label === label ? flagged : null),
    () => null,
  );
  useEffect(() => {
    if (typeof label !== "string") return undefined;
    mounted.set(label, (mounted.get(label) || 0) + 1);
    return () => {
      mounted.set(label, mounted.get(label) - 1);
    };
  }, [label]);
  return mine;
}

// Moves focus to a flagged control, unless a dialog is open and the control sits behind it.
export function useFlaggedFocus(flag, controlId) {
  useEffect(() => {
    if (!flag || !controlId) return;
    const dialogs = document.querySelectorAll('[role="dialog"]');
    const top = dialogs[dialogs.length - 1];
    const control = document.getElementById(controlId);
    if (control && (!top || top.contains(control))) control.focus();
  }, [flag, controlId]);
}
