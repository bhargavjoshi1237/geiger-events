"use client";

import React, { useState } from "react";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { cn } from "@/lib/utils";

const ROW = "flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-hover";

export function Swatch({ colour, className }) {
  return colour ? <span aria-hidden="true" className={cn("shrink-0 rounded-md border border-border-strong", className)} style={{ backgroundColor: colour }} /> : null;
}

function OptionText({ option }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-baseline gap-x-2 text-sm leading-5 text-foreground">
        {option.label}
        {option.recommended ? <span className="text-xs text-text-secondary">Recommended</span> : null}
      </span>
      {option.detail ? <span className="block text-xs leading-5 text-text-secondary">{option.detail}</span> : null}
    </span>
  );
}

// The question the conversation is waiting on. One answer sends at once; several are picked first. The message box takes any other answer.
export function QuestionCard({ question, onAnswer }) {
  const [picked, setPicked] = useState([]);
  const toggle = (label) => setPicked((prev) => (prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]));

  return (
    <section aria-label="Question" className="overflow-hidden rounded-xl border border-border bg-surface-card shadow-sm">
      <div className="flex items-start justify-between gap-3 py-2.5 pl-4 pr-2.5">
        <p className="min-w-0 pt-0.5 text-sm font-medium leading-5 text-foreground">{question.question}</p>
        <Button size="xs" variant="ghost" className="shrink-0 text-text-secondary hover:text-foreground" onClick={() => onAnswer("")}>Skip</Button>
      </div>
      <ul className="scrollbar-subtle max-h-[40vh] divide-y divide-border overflow-y-auto border-t border-border">
        {question.options.map((option) => (
          <li key={option.label}>
            {question.multiple ? (
              <label className={cn(ROW, "cursor-pointer")}>
                <Checkbox className="mt-0.5" checked={picked.includes(option.label)} onCheckedChange={() => toggle(option.label)} />
                <Swatch colour={option.colour} className="size-9" />
                <OptionText option={option} />
              </label>
            ) : (
              <button type="button" className={cn(ROW, "outline-none focus-visible:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")} onClick={() => onAnswer(option.label)}>
                <Swatch colour={option.colour} className="size-9" />
                <OptionText option={option} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {question.multiple ? (
        <div className="flex justify-end border-t border-border p-2.5">
          <Button size="sm" disabled={!picked.length} onClick={() => onAnswer(picked.join(", "))}>Use {picked.length || ""} Selected</Button>
        </div>
      ) : null}
    </section>
  );
}
