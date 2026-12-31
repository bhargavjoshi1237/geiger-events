"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { BoardMarkdown } from "@/components/boards/board_markdown";
import { groupParts, openChanges, replyText } from "@/lib/ai_builder/turns";
import { ChangeCard } from "./change_card";
import { QuietButton } from "./parts";
import { PersonMessage } from "./person_message";
import { PublishCard } from "./publish_card";
import { AnsweredCard } from "./question_card";
import { ReplyActions } from "./reply_actions";
import { StepsCard, Thinking } from "./steps_card";
import { VersionCard } from "./version_card";

const creditText = (amount) => {
  const value = Math.round((Number(amount) || 0) * 10) / 10;
  if (value > 0 && value < 0.1) return "Under 0.1 credits";
  return `${value.toLocaleString("en-US")} ${value === 1 ? "credit" : "credits"}`;
};

// A saved change stands on its own card; everything else in the run is one card of steps. Scrolling to a section isn't worth a line once it happened.
const isStep = (part) => !part.change && !(part.name === "show_section" && part.state !== "running");

function Steps({ parts, live, ...actions }) {
  const steps = parts.filter(isStep);
  return (
    <>
      {steps.length ? <StepsCard steps={steps} live={live} /> : null}
      {parts.filter((part) => part.change).map((part) => <ChangeCard key={part.id} change={part.change} {...actions} />)}
    </>
  );
}

// `data-reply` marks what the selection menu may quote.
export function Turn({ turn, working, event, onShow, onEdit, onUndo, onPublish, onReply, onRate, onBranch, onRerun, onRetry, onKeep }) {
  const [undoing, setUndoing] = useState(false);
  const undoAll = async () => {
    setUndoing(true);
    await onUndo(turn.id);
    setUndoing(false);
  };
  const groups = groupParts(turn.parts);
  const last = turn.parts.at(-1);
  // The newest card of steps says by itself that more is coming.
  const inCard = groups.at(-1)?.type === "steps" && isStep(last);
  const busy = inCard && last.state === "running";
  // Between steps nothing else on screen moves, so say it's still going.
  const thinking = working && !busy && last?.state !== "waiting" && last?.type !== "text";
  const several = Boolean(onUndo) && openChanges(turn).length > 1;
  const said = working ? "" : replyText(turn);
  return (
    <div className="space-y-4">
      {turn.text || turn.files.length ? <PersonMessage text={turn.text} quote={turn.quote} files={turn.files} unsent={turn.unsent} onRetry={onRetry} /> : null}
      <div className="space-y-3">
        {groups.length ? (
          <div data-reply="" className="space-y-3">
            {groups.map((group, i) => {
              if (group.type === "text") return <BoardMarkdown key={group.id} text={group.parts[0].text} className="text-pretty leading-[22px]" />;
              if (group.type === "question") return <AnsweredCard key={group.id} part={group.parts[0]} />;
              if (group.type === "publish") return <PublishCard key={group.id} event={event} onEdit={onEdit} onPublish={onPublish} />;
              if (group.type === "version") return group.parts[0].state === "done" ? <VersionCard key={group.id} offer={group.parts[0].input} kept={group.parts[0].kept} onKeep={(name) => onKeep({ turnId: turn.id, partId: group.id, name })} /> : null;
              return <Steps key={group.id} parts={group.parts} live={i === groups.length - 1 && (busy || (thinking && inCard))} onShow={onShow} onEdit={onEdit} onUndo={onUndo && ((changeId) => onUndo(turn.id, changeId))} />;
            })}
          </div>
        ) : null}
        {thinking && !inCard ? <Thinking key={turn.askedAt} since={turn.askedAt} /> : null}
        {!working && (said || onRerun || several || turn.charged !== null) ? (
          <div className="flex min-h-7 flex-wrap items-center gap-x-0.5 gap-y-1">
            {said || onRerun ? <ReplyActions text={said} rating={turn.rating} saved={Boolean(turn.position)} onReply={onReply} onRate={(rating) => onRate(turn.id, rating)} onBranch={onBranch && (() => onBranch(turn))} onRerun={onRerun} onKeep={onKeep && turn.position ? () => onKeep({ turnId: turn.id }) : undefined} /> : null}
            {several ? <QuietButton className={said || onRerun ? undefined : "-ml-2"} disabled={undoing} onClick={undoAll}>{undoing ? <Loader2 className="animate-spin" /> : null}Undo All</QuietButton> : null}
            {turn.charged !== null ? <span className="ml-auto text-xs leading-4 tabular-nums text-text-secondary">{creditText(turn.charged)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
