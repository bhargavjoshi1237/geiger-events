"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, ChevronDown, FileText, Loader2, Undo2 } from "lucide-react";

import { BoardMarkdown } from "@/components/boards/board_markdown";
import { Button } from "@geiger/ui/button";
import { groupParts, openChanges, replyText } from "@/lib/ai_builder/turns";
import { cn } from "@/lib/utils";
import { Swatch } from "./question_card";
import { ReplyActions } from "./reply_actions";

const SHOWN_DETAILS = 4;

export const creditText = (amount) => {
  const value = Math.round((Number(amount) || 0) * 10) / 10;
  if (value > 0 && value < 0.1) return "Under 0.1 credits";
  return `${value.toLocaleString("en-US")} ${value === 1 ? "credit" : "credits"}`;
};

export function PersonMessage({ text, quote = "", files = [], waiting = false, unsent = false }) {
  return (
    <div className={cn("flex flex-col items-end gap-1.5", waiting && "opacity-60")}>
      {quote ? <blockquote className="line-clamp-3 max-w-[85%] break-words border-l-2 border-border-strong pl-3 text-xs leading-5 text-text-secondary">{quote}</blockquote> : null}
      {files.map((name, i) => (
        <span key={`${name}-${i}`} className="inline-flex h-7 max-w-[85%] items-center gap-1.5 rounded-md border border-border bg-surface-subtle px-2 text-xs text-foreground">
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{name}</span>
        </span>
      ))}
      {text ? (
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-surface-hover px-4 py-2.5 text-sm leading-relaxed text-foreground">{text}</p>
      ) : null}
      {waiting || unsent ? <span className="text-xs text-text-secondary">{unsent ? "Not sent" : "Sends with the next step"}</span> : null}
    </div>
  );
}

function StepLine({ step }) {
  const Icon = { running: Loader2, failed: AlertTriangle, done: Check }[step.state];
  return (
    <li className="flex items-start gap-2 text-sm leading-5 text-text-secondary">
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {Icon ? <Icon className={cn("h-3.5 w-3.5", step.state === "running" && "animate-spin")} /> : null}
      </span>
      <span className="min-w-0 break-words">
        {step.label}
        {step.state === "stopped" ? " (stopped)" : ""}
        {step.state === "failed" && step.message ? <span className="block text-xs leading-5 text-text-tertiary">{step.message}</span> : null}
      </span>
    </li>
  );
}

// Finished lookups fold into one line; anything still running or gone wrong stays in view.
function QuietSteps({ steps }) {
  const [open, setOpen] = useState(false);
  const inView = steps.filter((step) => step.state === "running" || step.state === "failed");
  const ended = steps.filter((step) => !inView.includes(step));
  const folded = ended.length > 1 && !open;
  return (
    <div className="space-y-1">
      {folded ? (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-6 items-center gap-2 rounded-sm text-left text-sm leading-5 text-text-secondary outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex h-5 w-4 shrink-0 items-center justify-center"><Check className="h-3.5 w-3.5" /></span>
          <span className="min-w-0">{ended.at(-1).label} and {ended.length - 1} more</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
        </button>
      ) : null}
      <ul className="space-y-1">
        {(folded ? inView : steps).map((step) => <StepLine key={step.id} step={step} />)}
      </ul>
    </div>
  );
}

function ChangeRow({ change, onShow, onEdit }) {
  const [all, setAll] = useState(false);
  const details = change.details || [];
  const shown = all ? details : details.slice(0, SHOWN_DETAILS);
  return (
    <li className="flex items-start gap-2 py-2.5 pl-3.5 pr-2">
      <div className={cn("min-w-0 flex-1", change.undone && "text-text-tertiary")}>
        <button type="button" disabled={change.undone} onClick={() => onShow(change)} title="Show on the page"
          className={cn("-my-0.5 min-h-6 rounded-sm text-left text-sm font-medium leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring", change.undone ? "line-through" : "text-foreground hover:underline hover:underline-offset-2")}>
          {change.title}
        </button>
        {shown.length ? (
          <ul className={cn("mt-0.5 space-y-0.5 text-xs leading-5", change.undone ? "line-through" : "text-text-secondary")}>
            {shown.map((line, i) => <li key={`${line}-${i}`} className="break-words">{line}</li>)}
          </ul>
        ) : null}
        {details.length > shown.length ? (
          <button type="button" onClick={() => setAll(true)} className="min-h-6 rounded-sm text-xs leading-5 text-text-secondary underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Show {details.length - shown.length} more
          </button>
        ) : null}
      </div>
      {change.undone ? <span className="shrink-0 px-2 text-xs leading-5 text-text-tertiary">Undone</span> : (
        <Button size="xs" variant="ghost" className="shrink-0 text-text-secondary hover:text-foreground" aria-label={`Edit ${change.title}`} onClick={() => onEdit(change.section)}>Edit</Button>
      )}
    </li>
  );
}

function Steps({ parts, onShow, onEdit }) {
  const changes = parts.filter((part) => part.change);
  const quiet = parts.filter((part) => !part.change && !(part.name === "show_section" && part.state !== "running"));
  return (
    <div className="space-y-2">
      {quiet.length ? <QuietSteps steps={quiet} /> : null}
      {changes.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
          {changes.map((part) => <ChangeRow key={part.id} change={part.change} onShow={onShow} onEdit={onEdit} />)}
        </ul>
      ) : null}
    </div>
  );
}

// An answered question stays as a record; an open one is asked above the message box instead.
function Question({ part }) {
  if (!part.question || !part.answer) return null;
  const colour = part.options?.find((option) => option.label === part.answer)?.colour;
  return (
    <div className="text-sm leading-relaxed">
      <p className="text-text-secondary">{part.question}</p>
      <p className="flex items-center gap-2 font-medium text-foreground"><Swatch colour={colour} className="size-4 rounded" />{part.answer}</p>
    </div>
  );
}

function Publish({ draft, onPublish }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-card py-2.5 pl-3.5 pr-2.5">
      <p className="text-sm text-foreground">{draft ? "Check the date, place and prices, then publish." : "This event is live. Changes are already on its page."}</p>
      {draft ? <Button size="sm" className="shrink-0" onClick={onPublish}>Check and Publish</Button> : null}
    </div>
  );
}

// `data-reply` marks what the selection menu may quote.
export function Turn({ turn, working, draft, onShow, onEdit, onUndo, onPublish, onReply, onRate, onBranch, onRerun }) {
  const [undoing, setUndoing] = useState(false);
  const undo = async () => {
    setUndoing(true);
    await onUndo(turn.id);
    setUndoing(false);
  };
  const last = turn.parts.at(-1);
  // Between steps nothing else on screen moves, so say it's still going.
  const quiet = working && last?.state !== "running" && last?.state !== "waiting" && last?.type !== "text";
  const undoable = Boolean(onUndo) && openChanges(turn).length > 0;
  const said = working ? "" : replyText(turn);
  return (
    <div className="space-y-4">
      {turn.text || turn.files.length ? <PersonMessage text={turn.text} quote={turn.quote} files={turn.files} unsent={turn.unsent} /> : null}
      <div className="space-y-3">
        {turn.parts.length ? (
          <div data-reply="" className="space-y-3">
            {groupParts(turn.parts).map((group) => {
              if (group.type === "text") return <BoardMarkdown key={group.id} text={group.parts[0].text} />;
              if (group.type === "question") return <Question key={group.id} part={group.parts[0]} />;
              if (group.type === "publish") return <Publish key={group.id} draft={draft} onPublish={onPublish} />;
              return <Steps key={group.id} parts={group.parts} onShow={onShow} onEdit={onEdit} />;
            })}
          </div>
        ) : null}
        {quiet ? <ul><StepLine step={{ state: "running", label: "Thinking" }} /></ul> : null}
        {!working && (said || onRerun || turn.charged !== null || undoable) ? (
          <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
            {said || onRerun ? <ReplyActions text={said} rating={turn.rating} saved={Boolean(turn.position)} onReply={onReply} onRate={(rating) => onRate(turn.id, rating)} onBranch={onBranch && (() => onBranch(turn))} onRerun={onRerun} /> : null}
            {undoable ? (
              <Button size="xs" variant="ghost" className={cn("text-text-secondary hover:text-foreground", !said && !onRerun && "-ml-1.5")} disabled={undoing} onClick={undo}>{undoing ? <Loader2 className="animate-spin" /> : <Undo2 />}Undo Changes</Button>
            ) : null}
            {turn.charged !== null ? <span className="tabular-nums">{creditText(turn.charged)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
