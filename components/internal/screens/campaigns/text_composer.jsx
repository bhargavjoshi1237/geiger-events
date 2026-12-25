"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { callJson } from "@/lib/messaging/post_json";
import { renderText, smsSegments } from "@/lib/messaging/render";
import { TaggedInput } from "./message_composer";

function SmsFields({ content, onChange, invite, disabled }) {
  const { length, segments, unicode } = smsSegments(renderText({ content, values: {}, rsvp: invite, urls: { reply: () => "https://geiger.studio/events/e/m/00000000-0000-0000-0000-000000000000/reply" } }));
  return (
    <Field label="Message" hint={`About ${length} characters, billed as ${segments} ${segments === 1 ? "part" : "parts"} per person by Twilio.${unicode ? " Emoji and some accents make parts shorter." : ""} "Reply STOP to opt out." is added for you.${invite ? " So is a link to reply." : ""}`}>
      <TaggedInput rows={5} value={content.body} onChange={(body) => onChange({ body })} disabled={disabled} placeholder="e.g. Doors open at 7 tonight. See you there!" />
    </Field>
  );
}

// WhatsApp lets a business write first only with a template Meta approved, so the words live in Twilio and we fill in the gaps.
function WhatsAppFields({ projectId, content, onChange, invite, disabled }) {
  const [state, setState] = useState({ loading: true, templates: [] });
  useEffect(() => {
    let alive = true;
    callJson(`/api/connections/twilio/templates?projectId=${projectId}`, { method: "GET" }).then((res) => alive && setState({ loading: false, templates: res.templates || [], error: res.error }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  const chosen = state.templates.find((t) => t.sid === content.template?.sid);
  const keys = chosen?.variables || Object.keys(content.template?.variables || {});
  return (
    <div className="space-y-4">
      <Field label="Approved template" error={state.error} hint="Templates are written and approved in your Twilio account. Only approved ones can be sent.">
        <Select value={content.template?.sid || ""} disabled={disabled || state.loading} onValueChange={(sid) => {
          const t = state.templates.find((x) => x.sid === sid);
          onChange({ template: { sid, name: t?.name || "", variables: Object.fromEntries((t?.variables || []).map((k) => [k, ""])) }, body: t?.body || "" });
        }}>
          <SelectTrigger className="bg-surface-card">{state.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <SelectValue placeholder="Choose a template" />}</SelectTrigger>
          <SelectContent>
            {content.template?.sid && !chosen ? <SelectItem value={content.template.sid}>{content.template.name || content.template.sid}</SelectItem> : null}
            {state.templates.map((t) => <SelectItem key={t.sid} value={t.sid} disabled={t.status !== "approved"}>{t.name}{t.status === "approved" ? "" : ` (${t.status})`}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      {content.body ? <p className="whitespace-pre-wrap rounded-lg border border-border bg-surface-card p-3 text-sm text-foreground">{content.body}</p> : null}
      {keys.map((key) => (
        <Field key={key} label={`Fill in {{${key}}}`} hint={invite ? "Use {{rsvp_link}} for each person's reply link." : undefined}>
          <TaggedInput value={content.template?.variables?.[key]} disabled={disabled} onChange={(v) => onChange({ template: { ...content.template, variables: { ...content.template.variables, [key]: v } } })} placeholder="Text or a tag" />
        </Field>
      ))}
    </div>
  );
}

export function TextComposer({ channel, projectId, content, onChange, invite, disabled }) {
  return (
    <SectionCard>
      {channel === "push" ? (
        <div className="space-y-4">
          <Field label="Title"><TaggedInput value={content.pushTitle} onChange={(pushTitle) => onChange({ pushTitle })} disabled={disabled} placeholder="e.g. Doors open in 30 minutes" /></Field>
          <Field label="Message" hint={`${String(content.body || "").length} of 178 characters shown on a phone.`}><TaggedInput rows={3} value={content.body} onChange={(body) => onChange({ body })} disabled={disabled} placeholder="A short message" /></Field>
        </div>
      ) : channel === "whatsapp" ? (
        <WhatsAppFields projectId={projectId} content={content} onChange={onChange} invite={invite} disabled={disabled} />
      ) : (
        <SmsFields content={content} onChange={onChange} invite={invite} disabled={disabled} />
      )}
    </SectionCard>
  );
}
