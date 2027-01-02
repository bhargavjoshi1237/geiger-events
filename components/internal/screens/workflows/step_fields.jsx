"use client";

import React from "react";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { TaggedInput } from "@/components/internal/screens/campaigns/message_composer";
import { Field } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { cn } from "@/lib/utils";

import { catalogEntry, newSecret } from "./constants";

const WRITE_HERE = "write";

function Pick({ value, onChange, options, placeholder, ...control }) {
  return (
    <Select value={value || ""} onValueChange={onChange}>
      <SelectTrigger className="bg-surface-card" {...control}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
Pick.takesFieldId = true;

function SecretInput({ value, onChange }) {
  return (
    <div className="flex items-center gap-1">
      <Input readOnly aria-label="Signing secret" value={value || ""} placeholder="None yet" className="bg-surface-card font-mono text-xs" />
      <Button size="icon-sm" variant="ghost" aria-label="Copy secret" disabled={!value} onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied."), () => toast.error("Couldn't copy to the clipboard."))}><Copy className="h-4 w-4" /></Button>
      <Button size="icon-sm" variant="ghost" aria-label="Make a new secret" onClick={() => onChange(newSecret())}><RefreshCw className="h-4 w-4" /></Button>
    </div>
  );
}

const HINTS = { secret: "Check the Geiger-Signature header with this, the same way as in API & Webhooks." };

// The settings of one step, from its catalog entry. Shared by the list and the canvas.
export function StepFields({ step, onChange, setup, className }) {
  const entry = catalogEntry(step.type);
  const config = step.config || {};
  const fields = (entry?.fields || []).filter((f) => !f.hideWhen?.(config));
  if (!fields.length) return null;
  const set = (key) => (value) => onChange({ ...config, [key]: value });

  const control = (field) => {
    const value = config[field.key];
    if (field.type === "select") return <Pick value={value || field.default} onChange={set(field.key)} options={field.options.map((o) => ({ value: o, label: o }))} />;
    if (field.type === "template") {
      return <Pick value={value || WRITE_HERE} onChange={(v) => set(field.key)(v === WRITE_HERE ? "" : v)} options={[{ value: WRITE_HERE, label: "Write it here" }, ...setup.templates.map((t) => ({ value: t.id, label: `Template: ${t.name}` })), ...(value && !setup.templates.some((t) => t.id === value) ? [{ value, label: "A template that was deleted" }] : [])]} />;
    }
    if (field.type === "segment") return <Pick value={value} onChange={set(field.key)} placeholder={config.segment || "Choose a segment"} options={setup.segments.map((s) => ({ value: s.id, label: s.name }))} />;
    if (field.type === "tagged") return <TaggedInput rows={field.rows || 0} value={value} onChange={set(field.key)} placeholder={field.key === "subject" && config.templateId ? "Leave empty to use the template's" : ""} />;
    if (field.type === "secret") return <SecretInput value={value} onChange={set(field.key)} />;
    return <Input type={field.type === "number" ? "number" : "text"} min={field.type === "number" ? 0 : undefined} list={field.type === "tag" ? "workflow-tags" : undefined} value={value ?? ""} onChange={(e) => set(field.key)(e.target.value)} className="bg-surface-card" />;
  };

  return (
    <div className={cn("grid gap-3", className)}>
      {fields.map((field) => (
        <Field key={field.key} label={field.label} hint={HINTS[field.type]} className={field.rows || fields.length === 1 || field.type === "secret" ? "sm:col-span-full" : ""}>
          {control(field)}
        </Field>
      ))}
      <datalist id="workflow-tags">{setup.tags.map((t) => <option key={t} value={t} />)}</datalist>
    </div>
  );
}
