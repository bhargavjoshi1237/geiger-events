"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Trash2 } from "lucide-react";

import { EditorSectionHeader, SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { MARKS, closeItems, confirmFacts, groupItems, isConfirmed, openItems, syncCheck } from "@/lib/events/draft_check";
import { moveWaiting, waitingDates } from "@/lib/events/reuse/plan";
import { updateDraftCheck } from "@/lib/supabase/events";
import { AnswerField } from "./answer_field";
import { KeyFacts } from "./key_facts";

function ItemText({ item }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-text-secondary">{item.label}</p>
      {item.value ? <p className="mt-0.5 break-words text-sm font-medium text-foreground">{item.value}</p> : null}
      <p className="mt-0.5 break-words text-xs text-text-tertiary">{[MARKS[item.mark], item.where, item.note].filter(Boolean).join(" · ")}</p>
      {item.quote ? <p className="mt-0.5 break-words text-xs text-text-tertiary">“{item.quote}”</p> : null}
    </div>
  );
}

function OpenRow({ item, busy, onChange, onClose, onAnswer }) {
  const needed = item.mark === "needed";
  const button = (label, props) => <Button size="sm" aria-label={`${label}: ${item.label}`} {...props}>{label}</Button>;
  return (
    <li data-check-row={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <ItemText item={item} />
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {item.input ? <AnswerField item={item} onAnswer={onAnswer} /> : null}
        {item.section && !item.input ? (
          button(needed ? "Open Section" : "Change", { variant: "ghost", onClick: () => onChange(item.section) })
        ) : null}
        {!needed || item.optional ? (
          button(needed ? "Not Needed" : "Looks Right", { variant: "outline", disabled: busy, onClick: () => onClose([item.id]) })
        ) : null}
      </div>
    </li>
  );
}

export function DraftCheckSection({ event, headerItem, unsaved, onReload, onNavigate, onCommit, onDiscard }) {
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const root = useRef(null);
  const focusOn = useRef(null);
  const check = syncCheck(event.draftCheck, event);

  const open = openItems(check);
  const groups = groupItems(open);
  const rest = check.items.filter((item) => !open.includes(item));
  const confirmed = isConfirmed(check, event);
  const waiting = waitingDates(check, event);

  // An answered row disappears, so the keyboard moves on to the next one, or to the final check after the last.
  useEffect(() => {
    if (busy || focusOn.current === null) return;
    const rows = [...root.current.querySelectorAll("[data-check-row]")];
    const row = rows.find((el) => el.dataset.checkRow === focusOn.current) || rows[0];
    const target = row ? [...row.querySelectorAll("button")].pop() : root.current.querySelector("[data-check-final]");
    focusOn.current = null;
    target?.focus();
  }, [busy, event.draftCheck]);

  const rowAfter = (ids) => {
    const order = groups.flatMap(({ items }) => items.map((item) => item.id));
    return order.slice(order.indexOf(ids[ids.length - 1]) + 1).find((id) => !ids.includes(id)) || "";
  };

  // Answers are about saved values, so anything unsaved goes first, and each one is put on the checklist as it is stored now.
  const save = async (change, { ids = [], columns } = {}) => {
    setBusy(true);
    const ready = unsaved || columns ? await onCommit(columns || {}) : true;
    const saved = ready ? await updateDraftCheck(event.id, change) : null;
    if (saved) onReload(saved);
    else if (ready) toast.error("Couldn't save your answer. Try again.");
    focusOn.current = saved ? rowAfter(ids) : ids[0] || "";
    setBusy(false);
    return saved;
  };

  const close = (ids) => save(({ draftCheck }) => ({ draftCheck: closeItems(draftCheck, ids) }), { ids });
  const moveDates = (options) => save((saved) => moveWaiting(saved.draftCheck, saved), options);

  // Only what was on screen counts as confirmed, so a value someone else just changed asks for another look.
  const confirmFinal = async () => {
    const seen = confirmFacts(check, event);
    const saved = await save((now) => ({ draftCheck: isConfirmed(seen, now) ? confirmFacts(now.draftCheck, now) : now.draftCheck }));
    if (saved && !isConfirmed(saved.draftCheck, saved)) toast.error("These details changed since you opened this page. Read them once more.");
  };

  const finalNote = () => {
    if (open.length) return `${open.length} left to check above before you can confirm this.`;
    if (check.final === "done" && !confirmed) return "The date, time, venue or prices changed since you confirmed them. Read them once more.";
    return "This is what buyers will see. Read it once more before you publish.";
  };

  const discard = async () => {
    const yes = await confirm({
      title: "Discard this draft?",
      description: `"${event.name}" goes away. The event or files it was made from aren't touched.`,
      cancel: "Keep Draft",
      action: "Discard Draft",
      destructive: true,
    });
    if (yes) onDiscard?.();
  };

  return (
    <div ref={root} className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Check Your Draft"}
        description={headerItem?.desc || "What we filled in, where it came from, and what still needs you."}
      />

      {open.length ? (
        <SectionCard title={`${open.length} left to check`} description="You can publish once this list is empty. Changing something in its own section ticks it off too.">
          <div className="space-y-6">
            {groups.map(({ group, items }) => {
              const filled = items.filter((item) => item.mark !== "needed");
              return (
                <section key={group}>
                  <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
                    <h4 className="text-sm font-semibold text-foreground">{group}</h4>
                    {items.some((item) => waiting.includes(item)) ? (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => moveDates({ ids: [items[0].id] })}>
                        Move With Event Date
                      </Button>
                    ) : filled.length > 1 ? (
                      <Button size="sm" variant="ghost" aria-label={`All Look Right: ${group}`} disabled={busy} onClick={() => close(filled.map((item) => item.id))}>
                        All Look Right
                      </Button>
                    ) : null}
                  </div>
                  <ul className="divide-y divide-border">
                    {items.map((item) => (
                      <OpenRow
                        key={item.id}
                        item={item}
                        busy={busy}
                        onChange={onNavigate}
                        onClose={close}
                        onAnswer={(columns) => moveDates({ columns, ids: [item.id] })}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Final check"
        description={finalNote()}
        action={
          confirmed ? null : (
            <Button data-check-final size="sm" disabled={busy || open.length > 0} onClick={confirmFinal}>These Are Right</Button>
          )
        }
      >
        <KeyFacts event={event} />
      </SectionCard>

      {rest.length ? (
        <SectionCard title="Done" description="Everything already filled in or checked.">
          <ul className="divide-y divide-border">
            {rest.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                <ItemText item={item} />
                {item.section ? <Button size="sm" variant="ghost" aria-label={`Change: ${item.label}`} onClick={() => onNavigate(item.section)}>Change</Button> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" onClick={discard}><Trash2 className="h-4 w-4" /> Discard Draft</Button>
        {confirmed && !open.length ? (
          <Button data-check-final onClick={() => onNavigate("overview")}>Go to Overview <ArrowRight className="h-4 w-4" /></Button>
        ) : null}
      </div>
      {dialog}
    </div>
  );
}
