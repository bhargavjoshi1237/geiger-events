"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Loader2, Plus, Trash2 } from "lucide-react";

import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, LogoLoading, Badge } from "@geiger/ui";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { sessionCapacity } from "@/lib/agenda/sessions";
import { callJson } from "@/lib/messaging/post_json";
import { listSessionPeople } from "@/lib/supabase/agenda";

const SOURCES = { guest: "Added it themselves", assigned: "Assigned", team: "Added by your team" };

function PeopleList({ session }) {
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    listSessionPeople(session.id).then((rows) => {
      if (!alive) return;
      setFailed(rows === null);
      setPeople(rows || []);
    });
    return () => {
      alive = false;
    };
  }, [session.id, version]);

  const change = async (address, action) => {
    setBusy(address);
    const res = await callJson("/api/conference/places", { body: { sessionId: session.id, email: address, action } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    toast.success(action === "add" ? "Added. They'll get an email." : res.promoted ? "Removed. The next person on the waiting list has the place." : "Removed.");
    if (action === "add") setEmail("");
    setVersion((v) => v + 1);
  };

  if (!people) return <div className="flex justify-center py-10"><LogoLoading size={36} label="Loading people" /></div>;
  const going = people.filter((p) => p.status === "going").length;
  const capacity = sessionCapacity(session.config);

  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (email.trim()) change(email.trim(), "add"); }}>
        <Input type="email" aria-label="Email address" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Add someone by email" required />
        <Button type="submit" disabled={Boolean(busy)}>{busy === email.trim() && busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add</Button>
      </form>
      <div className="flex items-center justify-between text-xs text-text-secondary">
        <span className="tabular-nums">{going}{capacity ? ` of ${capacity} places taken` : " going"}{people.length > going ? `, ${people.length - going} waiting` : ""}</span>
        {people.length ? (
          <Button variant="ghost" size="sm" onClick={() => downloadCsv([{ header: "Name", value: (p) => p.name }, { header: "Email", value: (p) => p.email }, { header: "Status", value: (p) => p.status }], people, `${session.name || "session"}-people.csv`)}>
            <Download className="h-4 w-4" /> Export
          </Button>
        ) : null}
      </div>
      {failed ? <p className="py-6 text-center text-sm text-text-secondary">Couldn&apos;t load the list. Close this and try again.</p> : !people.length ? <p className="py-6 text-center text-sm text-text-secondary">Nobody has this session on their schedule yet.</p> : (
        <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{p.name || p.email}</p>
                <p className="truncate text-xs text-text-secondary">{[p.name ? p.email : "", SOURCES[p.source]].filter(Boolean).join(" · ")}</p>
              </div>
              {p.status === "waiting" ? <Badge variant="outline">Waiting</Badge> : null}
              <Button variant="ghost" size="icon" aria-label={`Remove ${p.name || p.email}`} disabled={Boolean(busy)} onClick={() => change(p.email, "remove")}>{busy === p.email ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Everyone with one session on their schedule, and the waiting list behind them.
export function SessionPeople({ session, onClose }) {
  return (
    <Dialog open={Boolean(session)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{session?.name || "Session"}</DialogTitle>
          <DialogDescription>People with this session on their schedule.</DialogDescription>
        </DialogHeader>
        {session ? <PeopleList key={session.id} session={session} /> : null}
      </DialogContent>
    </Dialog>
  );
}
