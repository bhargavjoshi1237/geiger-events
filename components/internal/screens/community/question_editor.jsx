"use client";

import React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Field } from "@/components/internal/shared/screen_kit";
import { FieldControl } from "@/components/internal/shared/records/record_fields";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Switch } from "@geiger/ui/switch";
import { QUESTION_TYPES, questionsOf } from "@/lib/community/questions";

const OPTIONS = { key: "options", type: "list", placeholder: "Add an option…" };

// The survey's questions. While typing, `form` holds them as they are; the plain list beside it is what the phone app reads.
export function QuestionEditor({ record, patch }) {
  const { form: typed, questions } = record.config;
  const inStep = Array.isArray(typed) && JSON.stringify(typed.map((q) => String(q.text || "").trim()).filter(Boolean)) === JSON.stringify(questions || []);
  const list = inStep ? typed : questionsOf(record);
  const save = (form) => patch({ config: { ...record.config, form, questions: form.map((q) => String(q.text || "").trim()).filter(Boolean) } });
  const set = (i, change) => save(list.map((q, j) => (j === i ? { ...q, ...change } : q)));
  const move = (i, by) => {
    const next = [...list];
    const [q] = next.splice(i, 1);
    next.splice(i + by, 0, q);
    save(next);
  };
  const texts = list.map((q) => String(q.text || "").trim());

  return (
    <div className="space-y-4">
      {list.map((q, i) => (
        <section key={q.id} aria-label={`Question ${i + 1}`} className="space-y-4 rounded-xl border border-border bg-surface-subtle p-4">
          <div className="flex items-start gap-2">
            <Field label={`Question ${i + 1}`} className="min-w-0 flex-1" error={texts[i] && texts.indexOf(texts[i]) < i ? "This question is already in the survey." : undefined}>
              <Input value={q.text || ""} maxLength={200} onChange={(e) => set(i, { text: e.target.value })} className="bg-surface-card" />
            </Field>
            <div className="flex pt-7">
              <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
              <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Remove question ${i + 1}`} onClick={() => save(list.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Answer">
              <Select value={q.type || "text"} onValueChange={(type) => set(i, { type })}>
                <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
                <SelectContent>{QUESTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Must be answered"><div className="flex h-9 items-center"><Switch aria-label="Must be answered" checked={Boolean(q.required)} onCheckedChange={(required) => set(i, { required })} /></div></Field>
            {["choice", "multi"].includes(q.type) ? <Field label="Options" className="sm:col-span-2"><FieldControl field={OPTIONS} value={q.options || []} values={record} onValue={(options) => set(i, { options })} /></Field> : null}
          </div>
        </section>
      ))}
      <Button variant="outline" onClick={() => save([...list, { id: crypto.randomUUID(), text: "", type: "text", options: [], required: false }])}><Plus className="h-4 w-4" /> Add Question</Button>
    </div>
  );
}
