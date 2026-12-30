"use client";

import React from "react";

import { Button } from "@geiger/ui/button";
import { creditsPath } from "@/lib/ai_builder/credits";
import { cn } from "@/lib/utils";
import { CARD } from "./parts";

const RETRY = {
  confirm_spend: "Keep Going",
  interrupted: "Continue",
  cut: "Continue",
  dropped: "Continue",
};

// A message that didn't arrive offers this by itself, right where it was written.
export const plainRetry = (problem) => Boolean(problem?.canRetry) && !RETRY[problem.code];

function textOf({ code, message, spent }) {
  if (code === "no_credits") return "You're out of credits. Your chat and event are saved.";
  if (code === "confirm_spend") return `This request has used ${Math.round(spent)} credits so far. Keep going?`;
  return message;
}

// Why the conversation stopped, and the one or two things that can be done about it. `retried` is whether the message above already offers to try again.
export function Notice({ problem, organizationId, retried, onRetry, onDismiss, onRestart, onSkipFile }) {
  const { code, canRetry, canSkipFile } = problem;
  // "Not sent" on the message says all there is to say.
  if (retried && code === "stopped") return null;
  return (
    <div role="alert" className={cn(CARD, "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3")}>
      <p className="min-w-0 flex-1 basis-48 text-pretty text-[13px] leading-5 text-foreground">{textOf(problem)}</p>
      <div className="flex shrink-0 items-center gap-1.5">
        {code === "confirm_spend" ? <Button size="sm" variant="ghost" onClick={onDismiss}>Stop Here</Button> : null}
        {code === "nothing_to_compact" ? <Button size="sm" variant="ghost" onClick={onDismiss}>OK</Button> : null}
        {canSkipFile ? <Button size="sm" variant="ghost" onClick={onSkipFile}>Send Without It</Button> : null}
        {code === "conversation_full" || code === "not_found" ? <Button size="sm" onClick={onRestart}>Start a New Chat</Button> : null}
        {canRetry && !retried ? <Button size="sm" variant={code === "no_credits" ? "ghost" : "default"} onClick={onRetry}>{RETRY[code] || "Try Again"}</Button> : null}
        {code === "no_credits" && organizationId ? (
          <Button size="sm" asChild><a href={creditsPath(organizationId)} target="_blank" rel="noreferrer">Buy Credits</a></Button>
        ) : null}
      </div>
    </div>
  );
}
