"use client";

import React, { useState } from "react";
import { CornerUpLeft, Loader2 } from "lucide-react";

import { BoardMarkdown } from "@/components/boards/board_markdown";
import { groupParts, openChanges, replyText } from "@/lib/ai_builder/turns";
import { ChangeLine } from "./change_line";
import { CreditsUsed } from "./credits_gauge";
import { IconButton, QuietButton } from "./parts";
import { PersonMessage } from "./person_message";
import { PublishCard } from "./publish_card";
import { AnsweredLine } from "./question_card";
import { ReplyActions } from "./reply_actions";
import { StepsLine, Thinking } from "./steps_line";
import { VersionLine } from "./version_line";

// A saved change has its own line; everything else in the run is one line of steps. Scrolling to a section isn't worth a line once it happened.
const isStep = (part) => !part.change && !(part.name === "show_section" && part.state !== "running");

function Steps({ parts, live, ...actions }) {
  const steps = parts.filter(isStep);
  return (
    <>
      {steps.length ? <StepsLine steps={steps} live={live} /> : null}
      {parts.filter((part) => part.change).map((part) => <ChangeLine key={part.id} change={part.change} {...actions} />)}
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
  // The newest line of steps says by itself that more is coming.
  const inSteps = groups.at(-1)?.type === "steps" && isStep(last);
  const busy = inSteps && last.state === "running";
  // Between steps nothing else on screen moves, so say it's still going.
  const thinking = working && !busy && last?.state !== "waiting" && last?.type !== "text";
  const several = Boolean(onUndo) && openChanges(turn).length > 1;
  const said = working ? "" : replyText(turn);
  const keep = onKeep && turn.position ? () => onKeep({ turnId: turn.id }) : undefined;
  const actions = Boolean(said || onRerun || keep);
  return (
    <div className="space-y-4">
      {turn.text || turn.files.length ? <PersonMessage text={turn.text} quote={turn.quote} picks={turn.picks} files={turn.files} unsent={turn.unsent} onRetry={onRetry} /> : null}
      <div className="space-y-3">
        {groups.length ? (
          <div data-reply="" className="flex flex-col gap-3 [&>[data-line]+[data-line]]:-mt-2">
            {groups.map((group, i) => {
              if (group.type === "text") return <BoardMarkdown key={group.id} text={group.parts[0].text} className="text-pretty leading-[22px]" />;
              if (group.type === "question") return <AnsweredLine key={group.id} part={group.parts[0]} />;
              if (group.type === "publish") return <PublishCard key={group.id} event={event} onEdit={onEdit} onPublish={onPublish} />;
              if (group.type === "version") return group.parts[0].state === "done" ? <VersionLine key={group.id} offer={group.parts[0].input} kept={group.parts[0].kept} onKeep={(name) => onKeep({ turnId: turn.id, partId: group.id, name })} /> : null;
              return <Steps key={group.id} parts={group.parts} live={i === groups.length - 1 && (busy || (thinking && inSteps))} onShow={onShow} onEdit={onEdit} onUndo={onUndo && ((changeId) => onUndo(turn.id, changeId))} />;
            })}
          </div>
        ) : null}
        {thinking && !inSteps ? <Thinking key={turn.askedAt} since={turn.askedAt} /> : null}
        {!working && (actions || several || turn.charged > 0) ? (
          <div className="flex min-h-7 flex-wrap items-center gap-x-0.5 gap-y-1">
            {actions ? <ReplyActions text={said} rating={turn.rating} saved={Boolean(turn.position)} onRate={(rating) => onRate(turn.id, rating)} onBranch={onBranch && (() => onBranch(turn))} onRerun={onRerun} onKeep={keep} /> : null}
            {several ? <QuietButton className={actions ? undefined : "-ml-2"} disabled={undoing} onClick={undoAll}>{undoing ? <Loader2 className="animate-spin" /> : null}Undo All</QuietButton> : null}
            <span className="-mr-1.5 ml-auto flex items-center">
              <CreditsUsed amount={turn.charged} />
              {said ? <IconButton icon={CornerUpLeft} label="Reply" onClick={() => onReply(said)} /> : null}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
