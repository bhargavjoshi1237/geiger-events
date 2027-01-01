"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, History, Link, ListChecks, MessageCircleQuestion, Palette, PenLine, Ticket } from "lucide-react";

import { SectionEmpty } from "@/components/internal/shared/screen_kit";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { shownWith } from "@/lib/ai_builder/runner";
import { Composer } from "./composer";
import { ContextMeter } from "./context_meter";
import { CreditsGauge } from "./credits_gauge";
import { Notice, plainRetry } from "./notice";
import { PersonMessage } from "./person_message";
import { QuestionCard } from "./question_card";
import { SelectionMenu } from "./selection_menu";
import { Turn } from "./turn";

// Within this distance of the end, the conversation follows new text.
const FOLLOW_PX = 120;

// Each suggestion is a short label and the words it puts in the message box.
const STARTS = {
  empty: {
    title: "Describe your event",
    text: "Say what it is, when and where, and what tickets cost. You can also paste a link, or attach a poster or PDF.",
    ideas: [
      { icon: History, label: "Reuse a past event", words: "Start from one of my past events" },
      { icon: Link, label: "Start from a link", words: "Use the details on this page: " },
      { icon: MessageCircleQuestion, label: "Ask me step by step", words: "Ask me what you need, one question at a time" },
    ],
  },
  filled: {
    title: "What should change?",
    text: "Ask for a change, or ask a question about this event.",
    ideas: [
      { icon: ListChecks, label: "What's missing?", words: "What's missing before I can publish?" },
      { icon: Ticket, label: "Add a ticket type", words: "Add a ticket type" },
      { icon: PenLine, label: "Write a description", words: "Write a short description for the page" },
      { icon: Palette, label: "Suggest a new look", words: "Suggest a new look for the page" },
    ],
  },
};

function Start({ empty, onPick }) {
  const { title, text, ideas } = STARTS[empty ? "empty" : "filled"];
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-5 pb-6 text-center">
      <div className="max-w-[320px] space-y-1.5">
        <h2 className="text-balance text-lg font-semibold leading-7 text-foreground">{title}</h2>
        <p className="text-pretty text-sm leading-relaxed text-text-secondary">{text}</p>
      </div>
      <ul className="flex max-w-md flex-wrap justify-center gap-2">
        {ideas.map(({ icon: Icon, label, words }) => (
          <li key={label}>
            <Button type="button" variant="outline" size="sm" onClick={() => onPick(words)} className="h-9 rounded-full bg-transparent text-[13px] font-normal text-text-secondary shadow-none md:h-8">
              <Icon className="size-3.5" aria-hidden="true" />{label}
            </Button>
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

function placeholderFor({ question, working, turns }, empty) {
  if (question) return "Or answer here";
  if (working) return "Add something while it works";
  return turns.length || !empty ? "Ask for a change" : "Describe your event";
}

// One chat: everything said so far, whatever it's waiting on, and the message box. `runner` is null until a chat is on its way. `composer` is the message box, which the page adds selected parts to.
export function Chat({ composer, picking, onSelect, state, runner, event, organizationId, onShow, onEdit, onUndo, onPublish, onRate, onBranch, onRerun, onRestart, onKeep }) {
  const { phase, turns, working, question, problem, queued, context, credits } = state;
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
              {queued.map((item, i) => <PersonMessage key={item.id} text={item.text} quote={item.quote} {...shownWith(item)} waiting={i ? "Sends after that" : "Sends next"} />)}
            </div>
          ) : <Start empty={empty} onPick={(idea) => composer.current?.fill(idea)} />}
        </div>
        {away ? (
          <Button type="button" size="icon-sm" variant="outline" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-surface-card" aria-label="Jump to Latest" title="Jump to Latest" onClick={toEnd}><ArrowDown /></Button>
        ) : null}
      </div>

      <div className="shrink-0 space-y-2 px-3 pb-3 pt-1 lg:px-4 lg:pb-4">
        {problem && phase === "ready" ? <Notice problem={problem} organizationId={organizationId} retried={resend} onRetry={runner.retry} onDismiss={runner.dismiss} onRestart={onRestart} onSkipFile={runner.sendWithoutFile} /> : null}
        {question ? <QuestionCard key={question.id} question={question} onAnswer={answer} /> : null}
        {!draft ? <p className="px-1 text-xs leading-5 text-text-secondary">{event.status === "Ended" ? "This event has ended. Changes still show on its page." : "This event is live. Changes show on its page straight away."}</p> : null}
        <Composer key={event.id} ref={composer} eventId={event.id} ready={phase === "ready"} working={working && !question} onSend={runner?.send} onStop={runner?.stop} placeholder={placeholderFor(state, empty)} picking={picking} onSelect={onSelect}
          aside={<CreditsGauge credits={credits} organizationId={organizationId} />}>
          {turns.length ? <ContextMeter context={context} working={working || phase !== "ready"} onCompact={runner?.compact} /> : null}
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
