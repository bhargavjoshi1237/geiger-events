"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ClipboardCheck, Download, Loader2, Users, X } from "lucide-react";

import { Button, Input, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { EmptyState, Field, LoadError, SearchInput, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { callJson } from "@/lib/messaging/post_json";
import { messageStats, sumStats } from "@/lib/supabase/message_sends";
import { listRoomPeople } from "@/lib/supabase/rooms";

const SHOWN = 100;

// Whether people register for a webinar, and everyone who did.
export function WebinarRegistration({ record, patch }) {
  const config = record.config || {};
  const set = (change) => patch({ config: { ...config, ...change } });
  const needed = config.requiresRegistration !== false;
  return (
    <div className="space-y-6">
      <SettingsList>
        <SettingRow icon={ClipboardCheck} title="People register first" description="They register on the event's Watch page and can join when it opens." checked={needed} onCheckedChange={(requiresRegistration) => set({ requiresRegistration })} />
      </SettingsList>
      {needed ? (
        <Field label="Registration on another site" hint="Leave empty to register people here. With a link, people register on that site and it gives them the way in." htmlFor="webinar-reg">
          <Input id="webinar-reg" value={config.registrationUrl || ""} onChange={(e) => set({ registrationUrl: e.target.value })} placeholder="https://…" />
        </Field>
      ) : null}
      {!config.eventId ? <p className="text-sm text-text-secondary">Link this webinar to an event first. People register on that event&apos;s Watch page.</p> : null}
      {needed && !config.registrationUrl ? <WebinarEmails record={record} set={set} /> : null}
      <RoomPeople record={record} />
    </div>
  );
}

const STEPS = [
  { key: "registered", title: "Confirmation", about: "Sent when someone registers, with a calendar file." },
  { key: "reminder", title: "Reminder", about: "Sent before it starts, to everyone who registered before then." },
  { key: "replay", title: "Replay ready", about: "Sent once the webinar has ended and has a replay link." },
];

// The three emails people get about a webinar, and how many went out.
function WebinarEmails({ record, set }) {
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    let alive = true;
    messageStats(record.projectId, "webinar", [record.id]).then((rows) => alive && setCounts(rows && sumStats(rows, (r) => r.step)));
    return () => {
      alive = false;
    };
  }, [record.projectId, record.id]);
  const line = (step) => {
    const c = counts?.get(step);
    if (!c) return "";
    return [`${c.sent} sent`, c.queued ? `${c.queued} waiting` : "", c.failed ? `${c.failed} failed` : "", c.skipped ? `${c.skipped} left out` : ""].filter(Boolean).join(" · ");
  };
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Emails</h3>
        <p className="text-xs text-text-secondary">Each goes out once per person. People who unsubscribed or gave up their place are left out.</p>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
        {STEPS.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-medium text-foreground">{s.title}</p>
              <p className="text-xs text-text-secondary">{s.about}</p>
              {line(s.key) ? <p className="mt-1 text-xs tabular-nums text-text-tertiary">{line(s.key)}</p> : null}
            </div>
            {s.key === "reminder" ? (
              <Select value={record.config?.reminder || "hour"} onValueChange={(reminder) => set({ reminder })}>
                <SelectTrigger aria-label="When the reminder is sent" className="h-11 w-full sm:h-9 sm:w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">No reminder</SelectItem>
                  <SelectItem value="hour">1 hour before</SelectItem>
                  <SelectItem value="day">1 day before</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoomPeople({ record }) {
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    let alive = true;
    listRoomPeople(record.id).then((rows) => {
      if (!alive) return;
      setFailed(!rows);
      setPeople(rows || []);
    });
    return () => {
      alive = false;
    };
  }, [record.id, attempt]);
  if (!people) return <div className="py-6"><LogoLoading size={36} label="Loading who registered" /></div>;
  if (failed) return <LoadError what="who registered" onRetry={() => { setPeople(null); setAttempt((n) => n + 1); }} />;
  if (!people.length) return <EmptyState icon={Users} title="Nobody has registered yet" description="People who register on the event's Watch page show up here." />;

  const remove = async (person) => {
    if (!(await confirm({ title: `Remove ${person.name || person.email}?`, description: "Their place opens up for someone else. They aren't told, and can register again.", action: "Remove", destructive: true }))) return;
    setBusy(person.id);
    const res = await callJson("/api/conference/rooms", { body: { id: record.id, action: "remove", email: person.email } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setPeople((list) => list.filter((p) => p.id !== person.id));
  };
  const q = search.trim().toLowerCase();
  const found = q ? people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(q)) : people;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-56"><SearchInput value={search} onChange={setSearch} placeholder="Search people…" /></div>
        <Button variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground" onClick={() => downloadCsv([{ header: "Name", value: (p) => p.name }, { header: "Email", value: (p) => p.email }, { header: "Registered at", value: (p) => p.created_at }], people, "webinar-registrations.csv")}>
          <Download className="h-4 w-4" /> Download CSV
        </Button>
      </div>
      <p className="text-xs text-text-secondary">{people.length} registered{found.length > SHOWN ? `, showing the first ${SHOWN}${q ? " that match" : ""}` : ""}</p>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
        {found.slice(0, SHOWN).map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{p.name || p.email}</p>
              {p.name ? <p className="truncate text-xs text-text-secondary">{p.email}</p> : null}
            </div>
            <Button variant="ghost" size="icon" className="h-11 w-11 text-text-secondary sm:h-9 sm:w-9" aria-label={`Remove ${p.name || p.email}`} disabled={busy === p.id} onClick={() => remove(p)}>
              {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
            </Button>
          </li>
        ))}
      </ul>
      {dialog}
    </div>
  );
}
