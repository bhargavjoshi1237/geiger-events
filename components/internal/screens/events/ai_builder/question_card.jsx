"use client";

import React, { useState } from "react";
import { Check, SkipForward } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { cn } from "@/lib/utils";
import { CARD, QuietButton, Swatch } from "./parts";

const ROW = "flex w-full items-center gap-3 rounded-lg border border-transparent bg-surface-hover px-2.5 py-2 text-left transition-colors hover:border-border-strong";

function Option({ option }) {
  return (
    <>
      <Swatch colour={option.colour} className="size-8 rounded-md" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13px] font-medium leading-5 text-foreground">{option.label}</span>
        {option.detail ? <span className="block break-words text-xs leading-[18px] text-text-secondary dark:text-muted-foreground">{option.detail}</span> : null}
      </span>
      {option.recommended ? <span className="shrink-0 text-xs leading-[18px] text-text-secondary dark:text-muted-foreground">{option.colour ? "Best match" : "Recommended"}</span> : null}
    </>
  );
}

// The question the conversation is waiting on. One answer sends at once; several are picked first. The message box takes any other answer.
export function QuestionCard({ question, onAnswer }) {
  const [picked, setPicked] = useState([]);
  const toggle = (label) => setPicked((prev) => (prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]));

  return (
    <section aria-label="Question" className={CARD}>
      <div className="flex items-start gap-3 py-3 pl-3.5 pr-2">
        <p className="min-w-0 flex-1 text-pretty break-words py-1 text-sm font-medium leading-5 text-foreground">{question.question}</p>
        <QuietButton onClick={() => onAnswer("")}>Skip</QuietButton>
      </div>
      <ul className="scrollbar-subtle flex max-h-[40vh] flex-col gap-1 overflow-y-auto px-2 pb-2">
        {question.options.map((option) => (
          <li key={option.label}>
            {question.multiple ? (
              <label className={cn(ROW, "cursor-pointer", picked.includes(option.label) && "border-border-strong")}>
                <Checkbox checked={picked.includes(option.label)} onCheckedChange={() => toggle(option.label)} />
                <Option option={option} />
              </label>
            ) : (
              <button type="button" className={cn(ROW, "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")} onClick={() => onAnswer(option.label)}>
                <Option option={option} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {question.multiple ? (
        <div className="flex justify-end px-2 pb-2">
          <Button size="sm" className="text-[13px]" disabled={!picked.length} onClick={() => onAnswer(picked.join(", "))}>Use {picked.length || ""} Selected</Button>
        </div>
      ) : null}
    </section>
  );
}

// What was asked and what the person said, kept in the chat.
export function AnsweredCard({ part }) {
  if (!part.question || !part.answer) return null;
  const skipped = part.answer === "Skipped";
  const colour = part.options?.find((option) => option.label === part.answer)?.colour;
  const Icon = skipped ? SkipForward : Check;
  return (
    <div className={cn(CARD, "flex items-center gap-3 px-3 py-2.5")}>
      {colour ? <Swatch colour={colour} className="size-8 rounded-md" /> : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-hover text-muted-foreground"><Icon className="size-4" aria-hidden="true" /></span>
      )}
      <div className="min-w-0">
        <p className="break-words text-xs leading-[18px] text-text-secondary">{part.question}</p>
        <p className={cn("break-words text-[13px] font-medium leading-5", skipped ? "text-muted-foreground" : "text-foreground")}>{part.answer}</p>
      </div>
    </div>
  );
}
