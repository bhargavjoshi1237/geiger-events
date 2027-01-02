"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";

import { EditorSectionHeader, Field, SectionCard, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Switch } from "@geiger/ui/switch";
import { Textarea } from "@geiger/ui/textarea";
import { useEventAccess } from "@/lib/events/use-event-access";
import { useEventConfig } from "@/lib/events/use-event-config";
import { listForms } from "@/lib/supabase/registration_forms";

import { PageHeadingCard } from "./section_heading";

const QUESTION_TYPES = [
  { value: "short", label: "Short text" },
  { value: "long", label: "Paragraph" },
  { value: "select", label: "Dropdown" },
  { value: "checkbox", label: "Checkbox" },
  { value: "number", label: "Number" },
  { value: "email", label: "Email" },
];
const typeLabel = (value) => QUESTION_TYPES.find((t) => t.value === value)?.label || "Short text";
const NONE = "none";
const EMPTY = { id: null, label: "", type: "short", required: false, options: "" };

// A shared form's questions come after the event's own. Only published forms can be used.
function FormPicker({ event, canEdit }) {
  const [formId, , saveFormId, saving] = useEventConfig(event, "formId", "");
  const [forms, setForms] = useState(null);
  useEffect(() => {
    let alive = true;
    listForms(event?.projectId).then((rows) => alive && setForms(rows ?? []));
    return () => {
      alive = false;
    };
  }, [event?.projectId]);

  const published = (forms || []).filter((f) => f.status === "Published");
  const chosen = (forms || []).find((f) => f.id === formId);
  return (
    <SectionCard title="Registration form" description="Attach a form from Registrations → Registration Forms. Guests answer it when they RSVP or book, and its opening dates and access rules apply to this event.">
      <Field label="Form">
        <Select
          value={formId || NONE}
          disabled={!canEdit || saving || !forms}
          onValueChange={(value) => saveFormId(value === NONE ? "" : value, { successMsg: value === NONE ? "Form removed." : "Form attached." })}
        >
          <SelectTrigger className="sm:max-w-sm"><SelectValue placeholder="No form" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No form</SelectItem>
            {published.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
            {chosen && chosen.status !== "Published" ? <SelectItem value={chosen.id}>{chosen.name} (draft)</SelectItem> : null}
          </SelectContent>
        </Select>
      </Field>
      {chosen && chosen.status !== "Published" ? <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">This form is a draft, so guests don&apos;t see it. Publish it to use it here.</p> : null}
      {chosen?.status === "Published" ? <p className="mt-2 text-sm text-text-secondary">{chosen.fields.length} {chosen.fields.length === 1 ? "question" : "questions"} from this form.</p> : null}
      {forms && !forms.length ? <p className="mt-2 text-sm text-text-secondary">You have no registration forms yet.</p> : null}
    </SectionCard>
  );
}

export function CustomQuestionsSection({ event, headerItem, onPatch }) {
  const [saved, , saveQuestions] = useEventConfig(event, "questions", []);
  const questions = Array.isArray(saved) ? saved : [];
  const { canEdit } = useEventAccess(event?.id);
  const [draft, setDraft] = useState(null);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    const label = draft.label.trim();
    if (!label) {
      flagField("Question", "Write the question.");
      return;
    }
    const options = [...new Set(draft.options.split("\n").map((o) => o.trim()).filter(Boolean))];
    if (draft.type === "select" && options.length < 2) {
      flagField("Choices", "Add at least two choices, one per line.");
      return;
    }
    const question = { id: draft.id ?? Date.now(), label, type: draft.type, required: draft.required, ...(draft.type === "select" ? { options } : {}) };
    const next = draft.id === null ? [...questions, question] : questions.map((q) => (q.id === draft.id ? question : q));
    if (await saveQuestions(next, { successMsg: draft.id === null ? "Question added." : "Question saved." })) setDraft(null);
  };

  const move = (index, by) => {
    const next = [...questions];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    saveQuestions(next);
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Custom Questions"}
        description={headerItem?.desc || "Questions appear in this order when guests register."}
        action={canEdit && questions.length ? <Button onClick={() => setDraft(EMPTY)}><Plus className="h-4 w-4" /> Add Question</Button> : null}
      />

      {questions.length ? <PageHeadingCard event={event} section="atregistration" onPatch={onPatch} /> : null}

      {questions.length ? (
        <div className="space-y-2">
          {questions.map((q, i) => (
            <div key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface-card px-3 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium text-foreground">{q.label}</p>
                <p className="text-xs text-text-secondary">
                  {typeLabel(q.type)}{q.type === "select" ? (q.options?.length ? ` · ${q.options.length} choices` : " · no choices yet, so guests can't answer it") : ""}
                </p>
              </div>
              {q.required ? <Badge variant="neutral">Required</Badge> : null}
              {canEdit ? (
                <div className="flex items-center">
                  <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon-sm" disabled={i === questions.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => setDraft({ ...EMPTY, ...q, options: (q.options || []).join("\n") })} aria-label="Edit question"><Pencil className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => saveQuestions(questions.filter((x) => x.id !== q.id), { successMsg: "Question removed." })} aria-label="Remove question"><Trash2 className="h-4 w-4" /></Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <SectionEmpty
          className="min-h-0"
          icon={ClipboardList}
          title="No questions yet"
          description="Guests are always asked for their name and email. Add anything else you need to know."
          actionLabel={canEdit ? "Add Question" : undefined}
          onAction={() => setDraft(EMPTY)}
        />
      )}

      <FormPicker event={event} canEdit={canEdit} />

      <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id === null ? "Add a question" : "Edit question"}</DialogTitle>
            <DialogDescription>Guests answer it when they RSVP or book this event.</DialogDescription>
          </DialogHeader>
          {draft ? (
            <div className="grid gap-4">
              <Field label="Question">
                <Input value={draft.label} maxLength={200} onChange={(e) => set("label")(e.target.value)} placeholder="e.g. T-shirt size" />
              </Field>
              <Field label="Answer type">
                <Select value={draft.type} onValueChange={set("type")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{QUESTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              {draft.type === "select" ? (
                <Field label="Choices" hint="One per line.">
                  <Textarea rows={5} value={draft.options} onChange={(e) => set("options")(e.target.value)} />
                </Field>
              ) : null}
              <label className="flex items-center justify-between rounded-lg border border-border bg-surface-card px-3 py-2.5 text-sm text-muted-foreground">
                Required question
                <Switch checked={draft.required} onCheckedChange={set("required")} />
              </label>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button onClick={save}>{draft?.id === null ? "Add Question" : "Save Question"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
