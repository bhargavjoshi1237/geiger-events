"use client";

import React, { useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { postTo } from "@/lib/messaging/post_json";

const ANSWERS = [["yes", "Yes, I'll be there"], ["maybe", "Maybe"], ["no", "No, I can't"]];
const SAID = {
  yes: ["Good to hear", "The organizer knows you'd like to come. Your place isn't booked until you register or get a ticket."],
  maybe: ["Noted as a maybe", "You can change your answer with this same link."],
  no: ["Thanks for letting them know", "You can change your answer with this same link."],
};

// The buttons in the email only choose; nothing is saved until the person confirms here, because link scanners open links too.
export function ReplyCard({ id, event, saved, chosen, eventUrl }) {
  const [answer, setAnswer] = useState(chosen || saved || "");
  const [done, setDone] = useState(chosen && chosen !== saved ? "" : saved || "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const send = async (value) => {
    setAnswer(value);
    setBusy(value);
    setError("");
    const res = await postTo(`/e/m/${id}/answer`, { answer: value });
    setBusy("");
    if (res.error) setError(res.error);
    else setDone(value);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{event.name}</h1>
        {event.when ? <p className="text-sm text-text-secondary">{event.when}</p> : null}
        {event.where ? <p className="text-sm text-text-secondary">{event.where}</p> : null}
      </div>
      <div className="space-y-3">
        <p className="text-sm font-medium text-foreground">Can you make it?</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {ANSWERS.map(([value, label]) => (
            <Button key={value} variant={answer === value ? "default" : "outline"} aria-pressed={done === value} disabled={Boolean(busy)} onClick={() => send(value)}>
              {busy === value ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {label}
            </Button>
          ))}
        </div>
        {!done && answer && !busy ? <p className="text-xs text-text-tertiary">Tap your answer to send it.</p> : null}
      </div>
      <div aria-live="polite">
        {error ? <p className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
        {done ? (
          <div className="space-y-3 border-t border-border pt-5">
            <p className="text-sm font-medium text-foreground">{SAID[done][0]}</p>
            <p className="text-sm text-text-secondary">{SAID[done][1]}</p>
            {done !== "no" ? (
              <Button asChild variant={done === "yes" ? "default" : "outline"}>
                <a href={eventUrl}>{done === "yes" ? "Book Your Place" : "See The Event"} <ArrowRight className="h-4 w-4" /></a>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
