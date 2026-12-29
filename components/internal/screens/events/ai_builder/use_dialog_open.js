"use client";

import { useSyncExternalStore } from "react";

// Dialogs are drawn straight under the body, so they come and go as its children.
function subscribe(listener) {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}

// Menus and pickers are small dialogs to a screen reader, but nothing is typed in them that could be lost.
const isOpen = () => document.querySelector('[role="dialog"][data-state="open"]:not([data-slot="popover-content"]), [role="alertdialog"][data-state="open"]') !== null;

// Whether a dialog is open anywhere on the page, such as the one a section opens to edit a ticket.
export const useDialogOpen = () => useSyncExternalStore(subscribe, isOpen, () => false);
