"use client";

import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Keyboard, Loader2, ScanLine, X } from "lucide-react";

import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { QrScanner } from "@/components/checkin_routes/qr_scanner";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { callJson } from "@/lib/messaging/post_json";
import { Section, outline } from "./parts";

const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const CSV = [["Name", "name"], ["Email", "email"], ["Company", "company"], ["Job title", "title"], ["Phone", "phone"], ["Message", "message"], ["Your note", "note"], ["When", "at"]].map(([header, key]) => ({ header, value: (l) => l[key] }));

function LeadRow({ lead, onNote }) {
  const [note, setNote] = useState(lead.note);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (note.trim() === lead.note) return;
    setSaving(true);
    await onNote(lead.id, note);
    setSaving(false);
  };
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-semibold text-foreground">{lead.name || "Guest"}</p>
        <p className="text-xs tabular-nums text-text-tertiary">{when(lead.at)}</p>
      </div>
      <p className="break-words text-sm text-text-secondary">{[[lead.title, lead.company].filter(Boolean).join(", "), lead.email, lead.phone].filter(Boolean).join(" · ") || "No contact details on their ticket"}</p>
      {lead.message ? <p className="whitespace-pre-line text-sm text-text-secondary">“{lead.message}”</p> : null}
      <div className="flex items-center gap-2">
        <Input aria-label={`Your note about ${lead.name || "this guest"}`} value={note} onChange={(e) => setNote(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} maxLength={1000} placeholder="Add a note" className="h-11 sm:h-9" />
        {saving ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-text-tertiary" /> : null}
      </div>
    </li>
  );
}

// The people who visited a stand: scan their badge or ticket, add notes, take the list home.
export function PartnerLeads({ path, events, leads, visits, onLeads }) {
  const [eventId, setEventId] = useState(events[0]?.id || "");
  const [mode, setMode] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const last = useRef("");

  const scan = async (text) => {
    if (busy || !text.trim()) return;
    setBusy(true);
    const res = await callJson(path, { body: { action: "scan", eventId, code: text } });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    onLeads(res.leads);
    setCode("");
    toast.success(res.lead.isNew ? `${res.lead.name} added.` : `${res.lead.name} was already on your list.`);
  };
  // The camera reads the same badge many times a second; each one counts once.
  const decoded = (text) => {
    if (text === last.current) return;
    last.current = text;
    scan(text);
  };
  const note = async (id, text) => {
    const res = await callJson(path, { body: { action: "note", id, note: text } });
    if (res.error) toast.error(res.error);
    else onLeads(res.leads);
  };

  return (
    <Section
      title="Your visitors"
      hint={`${leads.length} ${leads.length === 1 ? "person" : "people"} on your list${visits ? `, ${visits.toLocaleString("en")} ${visits === 1 ? "visit" : "visits"} to your page` : ""}.`}
      action={leads.length ? <Button variant="outline" className={outline} onClick={() => downloadCsv(CSV, leads, "visitors.csv")}><Download className="h-4 w-4" /> Download</Button> : null}
    >
      {events.length ? (
        <div className="space-y-3">
          {events.length > 1 ? (
            <Select value={eventId} onValueChange={setEventId}>
              <SelectTrigger aria-label="Event"><SelectValue /></SelectTrigger>
              <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
            </Select>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button className="h-11" onClick={() => { last.current = ""; setMode(mode === "scan" ? "" : "scan"); }}>{mode === "scan" ? <X className="h-4 w-4" /> : <ScanLine className="h-4 w-4" />} {mode === "scan" ? "Stop scanning" : "Scan a badge or ticket"}</Button>
            <Button variant="outline" className={`h-11 ${outline}`} aria-pressed={mode === "type"} onClick={() => setMode(mode === "type" ? "" : "type")}><Keyboard className="h-4 w-4" /> Type a code</Button>
          </div>
          <p className="text-xs text-text-tertiary">Ask first. Scanning adds the person&apos;s name, email, company and job title to your list.</p>
          {mode === "scan" ? <div className="mx-auto max-w-sm overflow-hidden rounded-xl border border-border"><QrScanner onDecode={decoded} paused={busy} /></div> : null}
          {mode === "type" ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); scan(code); }}>
              <Input aria-label="Code under the QR code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" placeholder="8 characters under the QR code" className="h-11 font-mono" />
              <Button type="submit" className="h-11" disabled={busy || !code.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Add</Button>
            </form>
          ) : null}
        </div>
      ) : <p className="text-sm text-text-secondary">You can scan badges once the organizer adds you to an event.</p>}
      {leads.length ? <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">{leads.map((l) => <LeadRow key={l.id} lead={l} onNote={note} />)}</ul> : null}
    </Section>
  );
}
