"use client";

import React, { useState } from "react";
import { Check, Copy, CornerUpLeft, RotateCw, Split, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast.error("Couldn't copy that. Select the text and copy it yourself.");
    return false;
  }
}

function Action({ icon: Icon, label, on, onClick }) {
  return (
    <Button type="button" size="icon-xs" variant="ghost" className={cn("text-muted-foreground hover:text-foreground", on && "text-foreground")} aria-label={label} aria-pressed={on} title={label} onClick={onClick}>
      <Icon className={cn(on && "fill-current")} />
    </Button>
  );
}

// What can be done with one reply. Rating and copying the chat need the reply to be saved first; only the last message can run again.
export function ReplyActions({ text, rating, saved, onReply, onRate, onBranch, onRerun }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const rate = (value) => onRate(rating === value ? null : value);
  return (
    <div className="-ml-1.5 flex items-center gap-0.5">
      {text ? <Action icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy"} onClick={copy} /> : null}
      {text && saved ? (
        <>
          <Action icon={ThumbsUp} label="Like" on={rating === 1} onClick={() => rate(1)} />
          <Action icon={ThumbsDown} label="Dislike" on={rating === -1} onClick={() => rate(-1)} />
        </>
      ) : null}
      {text ? <Action icon={CornerUpLeft} label="Reply" onClick={() => onReply(text)} /> : null}
      {onRerun ? <Action icon={RotateCw} label="Run Again" onClick={onRerun} /> : null}
      {text && saved && onBranch ? <Action icon={Split} label="New Chat From Here" onClick={onBranch} /> : null}
    </div>
  );
}
