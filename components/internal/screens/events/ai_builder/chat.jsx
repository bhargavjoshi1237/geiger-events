"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";

import { SectionEmpty } from "@/components/internal/shared/screen_kit";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Composer } from "./composer";
import { ContextMeter } from "./context_meter";
import { Notice, plainRetry } from "./notice";
import { PersonMessage } from "./person_message";
import { QuestionCard } from "./question_card";
import { SelectionMenu } from "./selection_menu";
import { Turn } from "./turn";

// Within this distance of the end, the conversation follows new text.
const FOLLOW_PX = 120;

const STARTS = {
  empty: {
    title: "Describe your event",
    text: "Say what it is, when and where, and what tickets cost. You can also paste a link, or attach a poster or PDF.",
    ideas: ["Start from one of my past events", "Use the details on this page: ", "Ask me what you need, one question at a time"],
  },
  filled: {
    title: "What should change?",
    text: "Ask for a change, or ask a question about this event.",
    ideas: ["What's missing before I can publish?", "Add a ticket type", "Write a short description for the page"],
  },
};

function Start({ empty, onPick }) {
  const { title, text, ideas } = STARTS[empty ? "empty" : "filled"];
  return (
    <div className="flex min-h-full flex-col justify-center gap-4 text-center">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <p className="text-sm leading-relaxed text-text-secondary">{text}</p>
      </div>
      <ul className="divide-y divide-border border-y border-border">
        {ideas.map((idea) => (
          <li key={idea}>
            <button type="button" onClick={() => onPick(idea)} className="w-full py-2.5 text-center text-sm text-text-secondary outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {idea.replace(/: $/, "")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function useFollow(signal, sent) {
  const scroller = useRef(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);

  // A message the person just sent always brings the conversation back to its end.
  useLayoutEffect(() => {
    following.current = true;
  }, [sent]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [signal, sent]);

  const onScroll = () => {
    const el = scroller.current;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    following.current = left < FOLLOW_PX;
    setAway(left > FOLLOW_PX * 2);
  };
  const toEnd = () => {
    following.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  };
  return { scroller, away, onScroll, toEnd };
}

function placeholderFor({ question, working, turns }) {
  if (question) return "Or type your own answer";
  if (working) return "Add something while it works";
  return turns.length ? "Ask for a change" : "Describe your event";
}

// One chat: everything said so far, whatever it's waiting on, and the message box. `runner` is null until a chat is on its way.
export function Chat({ state, runner, event, organizationId, onShow, onEdit, onUndo, onPublish, onRate, onBranch, onRerun, onRestart, onKeep }) {
  const { phase, turns, working, question, problem, queued, context } = state;
  const composer = useRef(null);
  const [dropping, setDropping] = useState(false);
  const { scroller, away, onScroll, toEnd } = useFollow(turns, turns.length + queued.length);
  const draft = event.status === "Draft";
  const empty = !event.date && !event.summary && !event.tickets?.length;
  const lastText = turns.at(-1)?.parts.findLast((part) => part.type === "text")?.text;

  // The card goes away with its answer, so typing goes on in the message box.
  const answer = (words) => {
    runner.answer(words);
    if (window.matchMedia("(pointer: fine)").matches) composer.current?.focus();
  };

  // A message that never arrived has its own way to go again.
  const resend = plainRetry(problem) && turns.at(-1)?.unsent === true;
  const canRerun = phase === "ready" && !working && !problem && !queued.length && !turns.at(-1)?.unsent;

  const reply = (words) => composer.current?.reply(words);

  const onDrop = (e) => {
    e.preventDefault();
    setDropping(false);
    composer.current?.attach([...e.dataTransfer.files]);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false);
      }}
      onDrop={onDrop}>
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="scrollbar-subtle h-full overflow-y-auto px-4 pb-5 pt-6">
          {phase === "opening" ? (
            <div className="flex min-h-full items-center justify-center"><LogoLoading size={40} aria-label="Opening the chat" /></div>
          ) : phase === "failed" ? (
            <div className="flex min-h-full flex-col justify-center">
              <SectionEmpty compact title="Couldn't open this chat" description={problem?.message} actionLabel="Try Again" onAction={runner.retry} />
            </div>
          ) : turns.length ? (
            <div className="space-y-8">
              {turns.map((turn, i) => (
                <Turn key={turn.id} turn={turn} working={working && i === turns.length - 1} event={event} onShow={onShow} onEdit={onEdit} onUndo={working ? undefined : onUndo} onPublish={onPublish}
                  onReply={reply} onRate={onRate} onKeep={onKeep} onBranch={working ? undefined : onBranch} onRerun={canRerun && i === turns.length - 1 ? onRerun : undefined} onRetry={resend && i === turns.length - 1 ? runner.retry : undefined} />
              ))}
              {queued.map((item, i) => <PersonMessage key={item.id} text={item.text} quote={item.quote} files={item.names ?? item.files.map((file) => file.name)} waiting={i ? "Sends after that" : "Sends next"} />)}
            </div>
          ) : <Start empty={empty} onPick={(idea) => composer.current?.fill(idea)} />}
        </div>
        {away ? (
          <Button size="sm" variant="outline" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full" onClick={toEnd}><ArrowDown />Jump to Latest</Button>
        ) : null}
      </div>

      <div className="shrink-0 space-y-2 px-3 pb-3 pt-1 lg:px-4 lg:pb-4">
        {problem && phase === "ready" ? <Notice problem={problem} organizationId={organizationId} retried={resend} onRetry={runner.retry} onDismiss={runner.dismiss} onRestart={onRestart} onSkipFile={runner.sendWithoutFile} /> : null}
        {question ? <QuestionCard key={question.id} question={question} onAnswer={answer} /> : null}
        {!draft ? <p className="px-1 text-xs leading-5 text-text-secondary">{event.status === "Ended" ? "This event has ended. Changes still show on its page." : "This event is live. Changes show on its page straight away."}</p> : null}
        <Composer key={event.id} ref={composer} eventId={event.id} ready={phase === "ready"} working={working && !question} onSend={runner?.send} onStop={runner?.stop} placeholder={placeholderFor(state)}>
          <ContextMeter context={context} working={working || phase !== "ready"} onCompact={runner?.compact} />
        </Composer>
      </div>
      <SelectionMenu root={scroller} onReply={reply} />

      {dropping ? (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-border-strong bg-background/90 text-sm font-medium text-foreground">
          Drop a poster or PDF
        </div>
      ) : null}
      <p className="sr-only" role="status">{working ? (question ? question.question : "") : lastText?.slice(0, 400)}</p>
    </div>
  );
}
