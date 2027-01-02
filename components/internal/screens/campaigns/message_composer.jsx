"use client";

import React, { useMemo, useRef } from "react";
import { ArrowDown, ArrowUp, Braces, CalendarDays, Heading, ImageIcon, MailQuestion, Minus, MousePointerClick, Plus, Trash2, Type } from "lucide-react";

import { Field, SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { MERGE_TAGS, mergeValues, renderEmail, toBlocks } from "@/lib/messaging/render";

const BLOCKS = [
  { type: "text", label: "Text", icon: Type, make: () => ({ text: "" }) },
  { type: "heading", label: "Heading", icon: Heading, make: () => ({ text: "" }) },
  { type: "button", label: "Button", icon: MousePointerClick, make: () => ({ label: "", url: "" }) },
  { type: "image", label: "Image", icon: ImageIcon, make: () => ({ url: "", alt: "", link: "" }) },
  { type: "event", label: "Event details", icon: CalendarDays, make: () => ({}) },
  { type: "rsvp", label: "Yes / Maybe / No buttons", icon: MailQuestion, make: () => ({}) },
  { type: "divider", label: "Line", icon: Minus, make: () => ({}) },
];
const META = Object.fromEntries(BLOCKS.map((b) => [b.type, b]));

// Older screens and the phone app read one plain text, so it's kept beside the blocks.
const plainBody = (blocks) => blocks.map((b) => b.text || (b.type === "button" ? b.label : "")).filter(Boolean).join("\n\n");

// An input with a menu that drops a tag at the cursor.
export function TaggedInput({ value, onChange, rows = 0, disabled, ...control }) {
  const ref = useRef(null);
  const insert = (tag) => {
    const el = ref.current;
    const at = el?.selectionStart ?? String(value || "").length;
    const end = el?.selectionEnd ?? at;
    onChange(`${String(value || "").slice(0, at)}{{${tag}}}${String(value || "").slice(end)}`);
    el?.focus();
  };
  const Control = rows ? Textarea : Input;
  return (
    <div className="flex items-start gap-2">
      <Control ref={ref} {...(rows ? { rows } : {})} value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1 bg-surface-card" {...control} />
      <ActionMenu label="Insert a tag" icon={Braces} disabled={disabled} items={MERGE_TAGS.map((t) => ({ label: t.label, onSelect: () => insert(t.key) }))} />
    </div>
  );
}
TaggedInput.takesFieldId = true;

function BlockEditor({ block, onChange, disabled, contactTags }) {
  const set = (key) => (e) => onChange({ [key]: e.target.value });
  return (
    <div className="space-y-3">
      {block.type === "text" ? (
        <Field label="Text" hint="Leave an empty line for a new paragraph. **bold** and [a link](https://…) work.">
          <TaggedInput rows={6} value={block.text} onChange={(text) => onChange({ text })} disabled={disabled} placeholder="Write your message…" />
        </Field>
      ) : null}
      {block.type === "heading" ? <Field label="Heading"><TaggedInput value={block.text} onChange={(text) => onChange({ text })} disabled={disabled} placeholder="A short headline" /></Field> : null}
      {block.type === "button" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Button text"><Input value={block.label || ""} onChange={set("label")} disabled={disabled} placeholder="Get tickets" className="bg-surface-card" /></Field>
          <Field label="Goes to" hint="A web address, or {{event_link}} for the event's page."><Input value={block.url || ""} onChange={set("url")} disabled={disabled} placeholder="{{event_link}}" className="bg-surface-card" /></Field>
        </div>
      ) : null}
      {block.type === "image" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Image address"><Input value={block.url || ""} onChange={set("url")} disabled={disabled} placeholder="https://…" className="bg-surface-card" /></Field>
          <Field label="Description" hint="Read out when the picture isn't shown."><Input value={block.alt || ""} onChange={set("alt")} disabled={disabled} className="bg-surface-card" /></Field>
        </div>
      ) : null}
      {block.type === "event" ? <p className="text-sm text-text-secondary">Shows the event&apos;s name, date, place and a link to its page.</p> : null}
      {block.type === "rsvp" ? <p className="text-sm text-text-secondary">Each person can answer, and you see who said what in the results.</p> : null}
      {contactTags?.length && !["divider", "rsvp"].includes(block.type) ? (
        <Field label="Only show to people tagged" hint="Leave empty to show it to everyone." className="max-w-xs">
          <Input list="composer-contact-tags" value={block.onlyTag || ""} onChange={set("onlyTag")} disabled={disabled} placeholder="Everyone" className="bg-surface-card" />
        </Field>
      ) : null}
    </div>
  );
}

// Builds an email out of blocks. `content` holds { subject, previewText, greeting, blocks }.
export function EmailComposer({ content, onChange, disabled = false, contactTags = [], showSubject = true, showGreeting = true, action = null }) {
  const blocks = toBlocks(content);
  const save = (next) => onChange({ blocks: next, body: plainBody(next) });
  const patch = (i, p) => save(blocks.map((b, at) => (at === i ? { ...b, ...p } : b)));
  const move = (i, by) => {
    const next = [...blocks];
    const [b] = next.splice(i, 1);
    next.splice(i + by, 0, b);
    save(next);
  };
  const add = (type) => save([...blocks, { id: crypto.randomUUID(), type, ...META[type].make() }]);

  return (
    <div className="space-y-6">
      {showSubject ? (
        <SectionCard title="Subject" action={action}>
          <div className="space-y-4">
            <Field label="Subject"><TaggedInput value={content.subject} onChange={(subject) => onChange({ subject })} disabled={disabled} placeholder="e.g. What's on this month" /></Field>
            <Field label="Preview text" hint="The snippet after the subject in most inboxes."><TaggedInput value={content.previewText} onChange={(previewText) => onChange({ previewText })} disabled={disabled} placeholder="Optional" /></Field>
            {showGreeting ? (
              <SettingsList>
                <SettingRow title="Start with your greeting" description="Adds the greeting and sign-off from Personalization." checked={Boolean(content.greeting)} disabled={disabled} onCheckedChange={(greeting) => onChange({ greeting })} />
              </SettingsList>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      <div className="space-y-3">
        {blocks.map((block, i) => {
          const meta = META[block.type];
          return (
            <section key={block.id || i} aria-label={`${meta.label} block`} className="rounded-xl border border-border bg-surface-subtle p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground"><meta.icon className="h-4 w-4 text-text-tertiary" /> {meta.label}</span>
                {!disabled ? (
                  <div className="flex items-center">
                    <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${meta.label.toLowerCase()}`} onClick={() => save(blocks.filter((_, at) => at !== i))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ) : null}
              </div>
              {block.type === "divider" ? <hr className="border-border" /> : <BlockEditor block={block} onChange={(p) => patch(i, p)} disabled={disabled} contactTags={contactTags} />}
            </section>
          );
        })}
        {!blocks.length ? <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-secondary">Nothing here yet. Add your first block below.</p> : null}
        <datalist id="composer-contact-tags">{contactTags.map((t) => <option key={t} value={t} />)}</datalist>
        {!disabled ? (
          <div className="flex flex-wrap gap-2">
            {BLOCKS.map((b) => (
              <Button key={b.type} size="sm" variant="outline" onClick={() => add(b.type)}><Plus className="h-3.5 w-3.5" /> {b.label}</Button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Exactly what the sender would build, for a made-up reader called Alex.
export function EmailPreview({ content, sender = {}, event = null, invite = false, className = "" }) {
  const mail = useMemo(() => {
    const blocks = toBlocks(content);
    return renderEmail({
      content: { ...content, blocks: invite && !blocks.some((b) => b.type === "rsvp") ? [...blocks, { type: "rsvp" }] : blocks },
      values: mergeValues({ name: "Alex Rivera", email: "alex@example.com", fallbackName: sender.fallbackName, event, eventWhen: event?.when, eventWhere: event?.where, eventUrl: event ? "https://geiger.studio/events" : "", ticketType: "General", organizer: sender.name }),
      tags: blocks.map((b) => b.onlyTag).filter(Boolean),
      event, organizer: sender.name, settings: sender,
      greeting: content.greeting ? sender.greeting : "",
      footerNote: "Why the person is getting this is explained here.",
      urls: { unsubscribe: "#", reply: () => "#" },
    });
  }, [content, sender, event, invite]);
  return (
    <div className={className}>
      <p className="mb-2 truncate text-sm font-medium text-foreground">{mail.subject || "No subject yet"}</p>
      <iframe title="Email preview" sandbox="" srcDoc={mail.html} className="h-[620px] w-full rounded-xl border border-border bg-white" />
    </div>
  );
}
