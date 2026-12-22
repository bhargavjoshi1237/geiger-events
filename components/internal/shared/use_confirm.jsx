"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@geiger/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";

// In-app replacement for window.confirm: `if (!(await confirm({ title, description, action }))) return;` — render `dialog` once.
export function useConfirm() {
  const [ask, setAsk] = useState(null);
  const [open, setOpen] = useState(false);
  const resolver = useRef(null);

  const confirm = useCallback((options) => {
    resolver.current?.(false);
    setAsk(options);
    setOpen(true);
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (value) => {
    setOpen(false);
    resolver.current?.(value);
    resolver.current = null;
  };

  const dialog = (
    <Dialog open={open} onOpenChange={(next) => !next && answer(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ask?.title}</DialogTitle>
          <DialogDescription>{ask?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => answer(false)}>
            {ask?.cancel || "Cancel"}
          </Button>
          <Button variant={ask?.destructive ? "destructive" : "default"} onClick={() => answer(true)}>
            {ask?.action || "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}

// Guards unsaved edits: warns before the tab closes, and `leave(fn)` asks before running an in-app exit.
export function useUnsavedGuard(dirty) {
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const leave = async (exit) => {
    if (
      dirty &&
      !(await confirm({
        title: "Discard unsaved changes?",
        description: "Your edits on this page haven't been saved. Leaving now loses them.",
        cancel: "Keep Editing",
        action: "Discard Changes",
        destructive: true,
      }))
    ) {
      return;
    }
    exit?.();
  };

  return { leave, dialog };
}
