"use client";

import React, { useState } from "react";
import { Check, Copy, History, MoreHorizontal, RotateCw, Split, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@geiger/ui/dropdown-menu";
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

function Rating({ icon: Icon, label, on, onSelect }) {
  return <DropdownMenuItem onSelect={onSelect}><Icon className={on ? "fill-current" : undefined} />{label}{on ? <><span className="sr-only">, chosen</span><Check className="ml-auto" /></> : null}</DropdownMenuItem>;
}

// The two things people do most stand under a reply; the rest is in its menu. Rating and copying the chat need the reply to be saved first; only the last message can run again.
export function ReplyActions({ text, rating, saved, onRate, onBranch, onRerun, onKeep }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const rate = (value) => onRate(rating === value ? null : value);
  const rated = Boolean(text && saved);
  return (
    <div className="-ml-1.5 flex items-center gap-0.5">
      {text ? <IconButton icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy"} onClick={copy} /> : null}
      {onRerun ? <IconButton icon={RotateCw} label="Run Again" onClick={onRerun} /> : null}
      {rated || onKeep ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton icon={MoreHorizontal} label="More" /></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            {onKeep ? <DropdownMenuItem onSelect={onKeep}><History />Save as Version</DropdownMenuItem> : null}
            {rated && onBranch ? <DropdownMenuItem onSelect={onBranch}><Split />New Chat From Here</DropdownMenuItem> : null}
            {rated ? (
              <>
                {onKeep || onBranch ? <DropdownMenuSeparator /> : null}
                <Rating icon={ThumbsUp} label="Good Reply" on={rating === 1} onSelect={() => rate(1)} />
                <Rating icon={ThumbsDown} label="Bad Reply" on={rating === -1} onSelect={() => rate(-1)} />
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
