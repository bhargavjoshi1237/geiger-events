"use client";

import React, { useState } from "react";
import { Check, Copy, CornerUpLeft, History, RotateCw, Split, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";

import { IconButton } from "./parts";

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast.error("Couldn't copy that. Select the text and copy it yourself.");
    return false;
  }
}

const Action = ({ on, ...props }) => <IconButton aria-pressed={on} className={on ? "text-foreground" : undefined} iconClassName={on ? "fill-current" : undefined} {...props} />;

// What can be done with one reply. Rating and copying the chat need the reply to be saved first; only the last message can run again.
export function ReplyActions({ text, rating, saved, onReply, onRate, onBranch, onRerun, onKeep }) {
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
      {onKeep ? <Action icon={History} label="Save as Version" onClick={onKeep} /> : null}
      {text && saved && onBranch ? <Action icon={Split} label="New Chat From Here" onClick={onBranch} /> : null}
    </div>
  );
}
