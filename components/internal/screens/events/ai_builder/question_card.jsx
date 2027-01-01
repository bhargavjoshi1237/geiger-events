"use client";

import React, { useState } from "react";
import { ArrowUp, Check, SkipForward } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { MAX_WORDS } from "@/lib/ai_builder/message";
import { cn } from "@/lib/utils";
import { CARD, IconButton, LINE, LineIcon, QuietButton, Swatch } from "./parts";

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

// The question the conversation is waiting on. One choice sends at once; several are picked first, and the person's own words go along with them.
export function QuestionCard({ question, onAnswer }) {
  const [picked, setPicked] = useState([]);
  const [own, setOwn] = useState("");
  const words = own.trim();
  const toggle = (label) => setPicked((prev) => (prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]));
  const submit = (e) => {
    e.preventDefault();
    const answer = [...picked, words].filter(Boolean).join(", ");
    if (answer) onAnswer(answer);
  };

  return (
    <section aria-label="Question" className={CARD}>
      <div className="flex items-start gap-3 py-3 pl-3.5 pr-2">
        <p className="min-w-0 flex-1 text-pretty break-words py-1 text-sm font-medium leading-5 text-foreground">{question.question}</p>
        <QuietButton onClick={() => onAnswer("")}>Skip</QuietButton>
      </div>
      <ul className="scrollbar-subtle flex max-h-[40vh] flex-col gap-1 overflow-y-auto px-2 pb-1">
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
      <form onSubmit={submit} className="space-y-2 px-2 pb-2">
        <div className="relative">
          <Input value={own} maxLength={MAX_WORDS} autoComplete="off" aria-label="Your own answer" placeholder="Type your own answer" onChange={(e) => setOwn(e.target.value)}
            className={cn("border-transparent bg-surface-hover px-2.5 shadow-none hover:border-border-strong md:text-[13px]", !question.multiple && "pr-10")} />
          {question.multiple ? null : (
            <span className="absolute inset-y-0 right-1.5 flex items-center"><IconButton type="submit" icon={ArrowUp} label="Send Answer" disabled={!words} /></span>
          )}
        </div>
        {question.multiple ? (
          <div className="flex justify-end">
            <Button type="submit" size="sm" className="text-[13px]" disabled={!picked.length && !words}>{words ? "Send Answer" : `Use ${picked.length || ""} Selected`}</Button>
          </div>
        ) : null}
      </form>
    </section>
  );
}

// What was asked and what the person said, kept in the chat.
export function AnsweredLine({ part }) {
  if (!part.question || !part.answer) return null;
  const skipped = part.answer === "Skipped";
  const colour = part.options?.find((option) => option.label === part.answer)?.colour;
  const Icon = skipped ? SkipForward : Check;
  return (
    <div data-line="" className={cn(LINE, "items-center gap-3")}>
      <LineIcon>{colour ? <Swatch colour={colour} className="size-4 rounded" /> : <Icon className="size-4" aria-hidden="true" />}</LineIcon>
      <div className="min-w-0 py-1">
        <p className="break-words text-text-secondary">{skipped ? <span className="text-foreground">Skipped Question - </span> : null}{part.question}</p>
        {skipped ? null : <p className="break-words text-foreground">{part.answer}</p>}
      </div>
    </div>
  );
}
