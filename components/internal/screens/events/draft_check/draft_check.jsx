"use client";

import React, { useContext, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, ListChecks, Trash2 } from "lucide-react";

import { EditorSectionHeader, SectionCard, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { MARKS, blocksPublishing, closeItems, groupItems, openItems, syncCheck } from "@/lib/events/draft_check";
import { EventSavedContext } from "@/lib/events/use-event-config";
import { updateEventMeta } from "@/lib/supabase/events";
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
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <ItemText item={item} />
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {item.input ? <AnswerField item={item} onAnswer={onAnswer} /> : null}
        {item.section && !item.input ? (
          <Button size="sm" variant="ghost" onClick={() => onChange(item.section)}>{needed ? "Open Section" : "Change"}</Button>
        ) : null}
        {!needed || item.optional ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onClose([item.id])}>{needed ? "Not Needed" : "Looks Right"}</Button>
        ) : null}
      </div>
    </li>
  );
}

export function DraftCheckSection({ event, headerItem, onNavigate, onCommit, onDiscard }) {
  const onSaved = useContext(EventSavedContext);
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const check = syncCheck(event.draftCheck, event);

  if (!check) return <SectionEmpty icon={ListChecks} title="Nothing to check" description="This event wasn't made from a past event or from your files." />;

  const open = openItems(check);
  const rest = check.items.filter((item) => !open.includes(item));
  const ready = !blocksPublishing(check);

  const save = async (next) => {
    setBusy(true);
    const ok = await updateEventMeta(event.id, { draftCheck: next });
    setBusy(false);
    if (!ok) return toast.error("Couldn't save your answer. Try again.");
    onSaved?.({ draftCheck: next });
  };

  const answer = async (columns) => {
    setBusy(true);
    const ok = await onCommit?.(columns);
    setBusy(false);
    if (ok) await save(syncCheck(check, { ...event, ...columns }));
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
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Check Your Draft"}
        description={headerItem?.desc || "What we filled in, where it came from, and what still needs you."}
      />

      {open.length ? (
        <SectionCard title={`${open.length} left to check`} description="You can publish once this list is empty. Changing something in its own section ticks it off too.">
          <div className="space-y-6">
            {groupItems(open).map(({ group, items }) => (
              <section key={group}>
                <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
                  <h4 className="text-sm font-semibold text-foreground">{group}</h4>
                  {items.length > 1 && items.every((item) => item.mark !== "needed") ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => save(closeItems(check, items.map((item) => item.id)))}>
                      All Look Right
                    </Button>
                  ) : null}
                </div>
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <OpenRow key={item.id} item={item} busy={busy} onChange={onNavigate} onClose={(ids) => save(closeItems(check, ids))} onAnswer={answer} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Final check"
        description="This is what buyers will see. Read it once more before you publish."
        action={
          check.final === "done" ? null : (
            <Button size="sm" disabled={busy || open.length > 0} onClick={() => save({ ...check, final: "done" })}>These Are Right</Button>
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
                {item.section ? <Button size="sm" variant="ghost" onClick={() => onNavigate(item.section)}>Change</Button> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" onClick={discard}><Trash2 className="h-4 w-4" /> Discard Draft</Button>
        {ready ? <Button onClick={() => onNavigate("overview")}>Go to Publishing <ArrowRight className="h-4 w-4" /></Button> : null}
      </div>
      {dialog}
    </div>
  );
}
