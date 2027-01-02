"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ClipboardList, Copy, Files, Link2Off, Loader2, Mail, UserPlus, Users, X } from "lucide-react";

import { ActionMenu, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { EmptyState, Field, LoadError } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { averageScore } from "@/lib/conference/papers";
import { callJson } from "@/lib/messaging/post_json";
import { listPaperReviews, listReviewers, reviewersWithProgress } from "@/lib/supabase/papers";
import { linkAction } from "./personal_link";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const NEW = "new";
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const ask = (body) => callJson("/api/conference/reviews", { body });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "4.3 of 5" with how many scores it's based on, for the list and the decision.
export function scoreText(reviews) {
  if (!reviews?.scored) return "";
  return `${reviews.average} of 5, ${plural(reviews.scored, "score", "scores")}`;
}

// Reloads when `version` changes. `failed` stays false while the first answer is on its way.
function useLoaded(load, deps) {
  const [state, setState] = useState({ rows: null, failed: false });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then((rows) => alive && setState((s) => ({ rows: rows || s.rows, failed: !rows })));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return { ...state, reload: () => setVersion((v) => v + 1) };
}

function NewReviewer({ busy, label, onAdd, children }) {
  const [who, setWho] = useState({ name: "", email: "" });
  const set = (key) => (e) => setWho((w) => ({ ...w, [key]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (await onAdd(who)) setWho({ name: "", email: "" });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="reviewer-name"><Input id="reviewer-name" value={who.name} onChange={set("name")} maxLength={200} placeholder="e.g. Grace Hopper" /></Field>
        <Field label="Email" htmlFor="reviewer-email"><Input id="reviewer-email" type="email" value={who.email} onChange={set("email")} maxLength={254} placeholder="name@example.com" /></Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !who.name.trim() || !who.email.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} {label}</Button>
        {children}
      </div>
    </form>
  );
}

// Who reviews one proposal, what each thinks, and the average. Reviewers score on their own page; nobody can score for them.
export function ReviewPanel({ record, commit }) {
  const { projectId } = useProject();
  const config = record.config || {};
  const reviews = useLoaded(() => listPaperReviews(record.id), [record.id]);
  const people = useLoaded(() => listReviewers(projectId), [projectId]);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();

  if (reviews.failed && !reviews.rows) return <LoadError what="the reviews" onRetry={reviews.reload} />;
  if (!reviews.rows) return <div className="flex justify-center py-8"><LogoLoading size={40} label="Loading reviews" /></div>;

  const list = reviews.rows;
  const free = (people.rows || []).filter((r) => !list.some((x) => x.reviewer_id === r.id) && r.email !== String(config.email || "").trim().toLowerCase());
  const settled = record.status === "Withdrawn" || Boolean(config.decision);
  const average = averageScore(list);
  const scored = list.filter((r) => r.score).length;

  const add = async (body) => {
    setBusy("add");
    const res = await ask({ action: "assign", paperId: record.id, ...body });
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    setChoice("");
    reviews.reload();
    people.reload();
    if (res.status && res.status !== record.status) commit({ status: res.status });
    toast.success(res.added ? "Added. Email them when you're ready." : "They already have this proposal.");
    return true;
  };
  const remove = async (r) => {
    if (!(await confirm({ title: `Take ${r.reviewer?.name || "this reviewer"} off?`, description: r.score ? "Their score and comment for this proposal are deleted." : "This proposal leaves their list.", action: "Take Off", destructive: true }))) return;
    setBusy(r.id);
    const res = await ask({ action: "remove", reviewId: r.id });
    setBusy("");
    if (res.error) return toast.error(res.error);
    reviews.reload();
  };
  const link = async (r, action) => {
    setBusy(r.id);
    const ok = await linkAction("reviewer", r.reviewer_id, action);
    setBusy("");
    if (ok && action === "send") reviews.reload();
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-2xl font-semibold tabular-nums text-foreground">{average === null ? "No scores yet" : `${average} of 5`}</p>
        <p className="text-sm text-text-secondary">{list.length ? `${scored} of ${plural(list.length, "reviewer", "reviewers")} scored it.` : "Add the people who should read this proposal."} The author never sees who reviewed it, the scores or the comments.</p>
      </div>

      {list.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
          {list.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="min-w-0 truncate text-sm font-medium text-foreground">{r.reviewer?.name || r.reviewer?.email || "Reviewer"}</p>
                  <p className={r.score ? "text-sm font-medium tabular-nums text-foreground" : "text-sm text-text-tertiary"}>{r.score ? `${r.score} of 5` : "No score yet"}</p>
                </div>
                {r.comment ? <p className="whitespace-pre-line break-words text-sm text-text-secondary">{r.comment}</p> : null}
                <p className="text-xs text-text-tertiary">{r.scored_at ? `Scored ${day(r.scored_at)}` : r.told_at ? `Emailed ${day(r.told_at)}` : "Not emailed yet"}</p>
              </div>
              {busy === r.id ? <Loader2 className="mt-1 h-4 w-4 animate-spin text-text-tertiary" /> : (
                <ActionMenu
                  label={`Actions for ${r.reviewer?.name || "this reviewer"}`}
                  items={[
                    ...(r.score || settled ? [] : [{ icon: Mail, label: r.told_at ? "Remind them by email" : "Email them their talks", onSelect: () => link(r, "send") }]),
                    { icon: Copy, label: "Copy their link", onSelect: () => link(r, "copy") },
                    { separator: true },
                    { icon: X, label: "Take off this proposal", variant: "destructive", onSelect: () => remove(r) },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {settled ? <p className="text-sm text-text-secondary">This proposal is settled, so nobody can score it any more.</p> : (
        <div className="space-y-3">
          {people.failed ? <LoadError what="your reviewers" onRetry={people.reload} /> : free.length ? (
            <Field label="Add a reviewer">
              <Select value={choice} disabled={Boolean(busy)} onValueChange={(v) => (v === NEW ? setChoice(NEW) : add({ reviewerId: v }))}>
                <SelectTrigger><SelectValue placeholder="Choose someone" /></SelectTrigger>
                <SelectContent>
                  {free.map((r) => <SelectItem key={r.id} value={r.id}>{r.name ? `${r.name} (${r.email})` : r.email}</SelectItem>)}
                  <SelectItem value={NEW}>Someone new…</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          {people.rows && (choice === NEW || !free.length) ? (
            <NewReviewer busy={busy === "add"} label="Add reviewer" onAdd={add}>
              {choice === NEW ? <Button type="button" variant="ghost" onClick={() => setChoice("")}>Cancel</Button> : null}
            </NewReviewer>
          ) : null}
        </div>
      )}

      {config.score || config.reviewerNotes ? (
        <div className="space-y-1 border-t border-border pt-4">
          <p className="text-sm font-medium text-foreground">Your team&apos;s earlier note{config.score ? `: ${config.score} of 5` : ""}</p>
          {config.reviewerNotes ? <p className="whitespace-pre-line break-words text-sm text-text-secondary">{config.reviewerNotes}</p> : null}
        </div>
      ) : null}
      {dialog}
    </div>
  );
}

function ReviewerList({ projectId, onChanged }) {
  const people = useLoaded(() => reviewersWithProgress(projectId), [projectId]);
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();
  const run = async (key, body, done) => {
    setBusy(key);
    const res = await ask(body);
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    toast.success(done(res));
    people.reload();
    onChanged();
    return true;
  };
  const link = async (r, action) => {
    setBusy(r.id);
    await linkAction("reviewer", r.id, action);
    setBusy("");
  };
  const dismiss = async (r) => {
    if (await confirm({ title: `Remove ${r.name || r.email}?`, description: r.scored ? `Their link stops working, and the ${plural(r.scored, "score", "scores")} they gave ${r.scored === 1 ? "is" : "are"} deleted.` : "Their link stops working.", action: "Remove", destructive: true })) run(r.id, { action: "dismiss", reviewerId: r.id }, () => "Removed.");
  };
  if (people.failed && !people.rows) return <LoadError what="your reviewers" onRetry={people.reload} />;
  if (!people.rows) return <div className="flex justify-center py-8"><LogoLoading size={40} label="Loading reviewers" /></div>;
  return (
    <div className="space-y-6">
      {people.rows.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
          {people.rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{r.name || r.email}</p>
                <p className="truncate text-xs text-text-secondary">{r.name ? `${r.email} · ` : ""}{r.asked ? `${r.scored} of ${r.asked} scored` : "No proposals yet"}</p>
              </div>
              {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin text-text-tertiary" /> : (
                <ActionMenu
                  label={`Actions for ${r.name || r.email}`}
                  items={[
                    { icon: Files, label: "Give every open proposal", onSelect: () => run(r.id, { action: "assign", reviewerId: r.id }, (res) => (res.added ? `${plural(res.added, "proposal", "proposals")} added. Email them when you're ready.` : "They already have every open proposal.")) },
                    ...(r.asked > r.scored ? [{ icon: Mail, label: "Email what's waiting", onSelect: () => link(r, "send") }] : []),
                    ...(r.asked ? [{ icon: Copy, label: "Copy their link", onSelect: () => link(r, "copy") }, { icon: Link2Off, label: "Switch their link off", onSelect: () => link(r, "revoke") }] : []),
                    { separator: true },
                    { icon: X, label: "Remove", variant: "destructive", onSelect: () => dismiss(r) },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={ClipboardList} title="No reviewers yet" description="Add the people who read the talks. They don't need an account: each gets a private link." />}
      <NewReviewer busy={busy === "new"} label="Add reviewer" onAdd={(who) => run("new", { action: "invite", projectId, ...who }, () => "Added. Give them proposals next.")} />
      {dialog}
    </div>
  );
}

// Everyone who reviews talks in this project, opened from the list of proposals.
export function ReviewersButton({ onChanged }) {
  const { projectId } = useProject();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className={outline} onClick={() => setOpen(true)}><Users className="h-4 w-4" /> Reviewers</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Reviewers</DialogTitle>
            <DialogDescription>They score talks from 1 to 5 on their own page and say why. You make the decision.</DialogDescription>
          </DialogHeader>
          {open && projectId ? <ReviewerList projectId={projectId} onChanged={onChanged} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
