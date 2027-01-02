"use client";

import React from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { MERGE_TAGS } from "@/lib/messaging/render";

async function copyTag(tag) {
  try {
    await navigator.clipboard.writeText(tag);
    toast.success(`Copied ${tag}`);
  } catch {
    toast.error("Couldn't copy to the clipboard.");
  }
}

export function TagList() {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {MERGE_TAGS.map(({ key, label }) => (
        <button key={key} type="button" onClick={() => copyTag(`{{${key}}}`)} className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-card px-3 py-2 text-left transition-colors hover:bg-surface-hover">
          <span className="min-w-0">
            <code className="text-sm text-foreground">{`{{${key}}}`}</code>
            <span className="block text-xs text-text-secondary">{label}</span>
          </span>
          <Copy className="h-4 w-4 shrink-0 text-text-tertiary transition-colors group-hover:text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}
