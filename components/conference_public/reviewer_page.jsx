"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Check, Download, Loader2 } from "lucide-react";

import { Button, Textarea, cn } from "@geiger/ui";
import { fileSize } from "@/lib/conference/file_rules";
import { SCORES } from "@/lib/conference/papers";
import { callJson } from "@/lib/messaging/post_json";
import { LabeledField, Section, outline } from "./parts";

function Files({ item, base }) {
  const [busy, setBusy] = useState("");
  const open = async (file) => {
    setBusy(file.id);
    const res = await callJson(`${base}/file`, { body: { id: item.id, fileId: file.id } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    window.location.assign(res.url);
  };
  return (
    <ul className="flex flex-wrap gap-2">
      {item.files.map((f) => (
        <li key={f.id} className="min-w-0 max-w-full">
          <Button type="button" variant="outline" className={cn("h-11 max-w-full sm:h-9", outline)} disabled={Boolean(busy)} onClick={() => open(f)}>
            {busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} <span className="truncate">{f.name}</span> <span className="shrink-0 text-xs text-text-tertiary">{fileSize(f.size)}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Talk({ item, base, onSaved }) {
  const [draft, setDraft] = useState({ score: item.score, comment: item.comment });
  const [busy, setBusy] = useState(false);
  const dirty = draft.score !== item.score || draft.comment.trim() !== item.comment;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await callJson(`${base}/save`, { body: { id: item.id, ...draft } });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    onSaved({ score: res.score, comment: res.comment, scoredAt: res.scoredAt });
    setDraft({ score: res.score, comment: res.comment });
    toast.success("Saved.");
  };
  return (
    <Section title={item.title} hint={[item.event, item.track, item.format].filter(Boolean).join(" · ")} action={<span className="text-sm tabular-nums text-text-secondary">{item.score ? `You gave it ${item.score} of 5` : item.closed ? "Closed" : "Not scored yet"}</span>}>
      {item.abstract ? <p className="max-w-prose whitespace-pre-line break-words text-sm leading-relaxed text-foreground">{item.abstract}</p> : null}
      {item.author || item.bio ? (
        <div className="max-w-prose space-y-1 text-sm text-text-secondary">
          <p className="font-medium text-foreground">{[item.author, item.company].filter(Boolean).join(", ")}</p>
          {item.bio ? <p className="whitespace-pre-line break-words leading-relaxed">{item.bio}</p> : null}
        </div>
      ) : null}
      {item.links.length ? <ul className="space-y-1">{item.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sm text-foreground underline underline-offset-4">{l}</a></li>)}</ul> : null}
      {item.files.length ? <Files item={item} base={base} /> : null}
      {item.closed ? <p className="border-t border-border pt-4 text-sm text-text-secondary">This one is settled, so scores can&apos;t change any more.{item.comment ? ` You wrote: “${item.comment}”` : ""}</p> : (
        <form onSubmit={save} className="space-y-4 border-t border-border pt-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">Your score</legend>
            <div className="grid grid-cols-5 gap-2 sm:max-w-md">
              {SCORES.map(([score, word]) => (
                <label key={score} className={cn("flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-lg border px-1 py-2 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", draft.score === score ? "border-foreground bg-surface-active text-foreground" : "border-border bg-surface-card text-text-secondary hover:border-border-strong")}>
                  <input type="radio" name={`score-${item.id}`} value={score} checked={draft.score === score} onChange={() => setDraft((d) => ({ ...d, score }))} className="sr-only" />
                  <span className="text-base font-semibold tabular-nums">{score}</span>
                  <span className="text-[11px] leading-tight">{word}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <LabeledField label="Why" hint="Optional, but it helps them decide." htmlFor={`why-${item.id}`}>
            <Textarea id={`why-${item.id}`} rows={3} maxLength={4000} value={draft.comment} onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))} />
          </LabeledField>
          <Button type="submit" className="h-11 w-full sm:h-9 sm:w-auto" disabled={busy || !draft.score || !dirty}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {item.score && !dirty ? "Saved" : "Save"}</Button>
        </form>
      )}
    </Section>
  );
}

// A reviewer's own page: each talk they were asked about, with a score and a comment. Unscored ones come first when the page opens.
export function ReviewerPage({ token, initial, organizer }) {
  const base = `/e/reviewer/${encodeURIComponent(token)}`;
  const [items, setItems] = useState(() => [...initial.items].sort((a, b) => Number(a.closed) - Number(b.closed) || Number(Boolean(a.score)) - Number(Boolean(b.score))));
  const open = items.filter((i) => !i.closed);
  if (!items.length) return <p className="text-sm text-text-secondary">There&apos;s nothing to review right now. {organizer} will write when there is.</p>;
  return (
    <div className="space-y-6">
      {open.length ? <p className="text-sm tabular-nums text-text-secondary" aria-live="polite">{open.filter((i) => i.score).length} of {open.length} scored. You can change a score until the organizer decides.</p> : null}
      {items.map((item) => <Talk key={item.id} item={item} base={base} onSaved={(saved) => setItems((list) => list.map((i) => (i.id === item.id ? { ...i, ...saved } : i)))} />)}
    </div>
  );
}
