"use client";

import React from "react";

import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Textarea } from "@geiger/ui/textarea";

const Mark = ({ on }) => (on ? <span className="ml-1 text-red-600 dark:text-red-400">*</span> : null);

// Every kind of question an organizer can ask. `questions` come from questionsToAsk, so hidden ones are already gone.
export function QuestionList({ questions, answers, setAnswer }) {
  return questions.map((q) => {
    const value = answers[q.id];
    const id = `q-${q.id}`;
    const set = setAnswer(q.id);
    if (q.type === "checkbox") {
      return (
        <label key={q.id} htmlFor={id} className="flex items-start gap-2.5 text-sm text-foreground">
          <Checkbox id={id} checked={Boolean(value)} onCheckedChange={(v) => set(Boolean(v))} className="mt-0.5" />
          <span>{q.label}<Mark on={q.required} /></span>
        </label>
      );
    }
    return (
      <div key={q.id} className="space-y-1.5">
        <label htmlFor={id} className="text-sm font-medium text-foreground">{q.label}<Mark on={q.required} /></label>
        {q.type === "long" || q.type === "textarea" ? (
          <Textarea id={id} rows={3} maxLength={2000} value={value || ""} onChange={(e) => set(e.target.value)} />
        ) : q.type === "select" ? (
          <Select value={value ? String(value) : ""} onValueChange={set}>
            <SelectTrigger id={id}><SelectValue placeholder="Choose one" /></SelectTrigger>
            <SelectContent>
              {(q.options || []).filter((o) => String(o).trim()).map((o) => <SelectItem key={String(o)} value={String(o)}>{String(o)}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <Input id={id} type={q.type === "number" ? "number" : q.type === "email" ? "email" : "text"} maxLength={2000} value={value ?? ""} onChange={(e) => set(e.target.value)} />
        )}
      </div>
    );
  });
}
