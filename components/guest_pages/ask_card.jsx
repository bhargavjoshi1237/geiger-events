"use client";

import React, { useState } from "react";
import { Check, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Textarea } from "@geiger/ui/textarea";
import { choicesOf } from "@/lib/community/questions";
import { postTo } from "@/lib/messaging/post_json";
import { cn } from "@/lib/utils";

function Choices({ question, value, onChange, disabled }) {
  const choices = choicesOf(question);
  const many = question.type === "multi";
  const scale = ["rating", "nps"].includes(question.type);
  const picked = many ? value || [] : [value];
  const toggle = (choice) => onChange(many ? (picked.includes(choice) ? picked.filter((c) => c !== choice) : [...picked, choice]) : choice);
  return (
    <>
      <div role={many ? "group" : "radiogroup"} aria-label={question.text} className={scale ? "flex flex-wrap gap-1.5" : "grid gap-2"}>
        {choices.map((choice) => {
          const on = picked.includes(choice);
          return (
            <button
              key={choice}
              type="button"
              role={many ? "checkbox" : "radio"}
              aria-checked={on}
              disabled={disabled}
              onClick={() => toggle(choice)}
              className={cn("rounded-lg border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60", scale ? "h-10 min-w-10 px-2 text-center tabular-nums" : "flex items-center justify-between gap-3 px-4 py-3 text-left", on ? "border-foreground bg-surface-active font-medium text-foreground" : "border-border bg-surface-card text-foreground hover:border-border-strong")}
            >
              {choice}
              {on && !scale ? <Check className="h-4 w-4 shrink-0" /> : null}
            </button>
          );
        })}
      </div>
      {question.type === "nps" ? <p className="mt-2 flex justify-between text-xs text-text-tertiary"><span>Not at all likely</span><span>Very likely</span></p> : null}
    </>
  );
}

function Results({ results, single }) {
  return (
    <div className="space-y-6">
      {results.questions.map((q) => (
        <div key={q.id} className="space-y-3">
          {single ? null : <p className="text-sm font-medium text-foreground">{q.text}</p>}
          {q.bars.map((b) => (
            <div key={b.answer} className="space-y-1">
              <div className="flex justify-between gap-3 text-sm"><span className="text-foreground">{b.answer}</span><span className="tabular-nums text-text-secondary">{b.share}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-strong"><div className="h-full rounded-full bg-foreground" style={{ width: `${b.share}%` }} /></div>
            </div>
          ))}
        </div>
      ))}
      <p className="text-xs text-text-tertiary">{results.responses.toLocaleString("en-US")} {results.responses === 1 ? "person" : "people"} answered</p>
    </div>
  );
}

// A poll or survey as a guest sees it. Answers can be changed for as long as it's open.
export function AskCard({ id, poll, title, intro, questions, open, saved, results: first }) {
  const [answers, setAnswers] = useState(saved || {});
  const [results, setResults] = useState(first);
  const [done, setDone] = useState(Boolean(saved));
  const [editing, setEditing] = useState(open && !saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await postTo(`/e/ask/${id}/respond`, { answers });
    setBusy(false);
    if (res.error) return setError(res.error);
    setResults(res.results);
    setDone(true);
    return setEditing(false);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
        {intro && editing ? <p className="whitespace-pre-wrap text-sm text-text-secondary">{intro}</p> : null}
      </div>
      {editing ? (
        <form onSubmit={send} className="space-y-6">
          {questions.map((q) => (
            <div key={q.id} className="space-y-3">
              {poll ? (q.type === "multi" ? <p className="text-sm text-text-secondary">Pick as many as you like.</p> : null) : <p className="text-sm font-medium text-foreground">{q.text}{q.required ? null : <span className="font-normal text-text-tertiary"> (optional)</span>}</p>}
              {choicesOf(q) ? <Choices question={q} value={answers[q.id]} disabled={busy} onChange={(value) => setAnswers((a) => ({ ...a, [q.id]: value }))} /> : <Textarea aria-label={q.text} rows={3} maxLength={2000} disabled={busy} value={answers[q.id] || ""} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} className="bg-surface-card" />}
            </div>
          ))}
          {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {poll ? "Vote" : "Send Answers"}</Button>
        </form>
      ) : (
        <div className="space-y-5" aria-live="polite">
          {done ? <p className="text-sm text-text-secondary">{poll ? "Your vote is in." : "Thank you, your answers are in."}{open ? "" : " This is closed now."}</p> : <p className="text-sm text-text-secondary">This isn&apos;t taking answers any more.</p>}
          {results?.questions.length ? <Results results={results} single={poll} /> : null}
          {open && done ? <Button variant="outline" onClick={() => setEditing(true)}>{poll ? "Change Vote" : "Change Answers"}</Button> : null}
        </div>
      )}
    </div>
  );
}
