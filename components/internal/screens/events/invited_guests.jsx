"use client";

import React, { useEffect, useState } from "react";
import { Loader2, MailPlus, Send, UserMinus } from "lucide-react";
import { toast } from "sonner";

import { DataTable, EmptyState, Field, LoadError, SectionCard, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { LogoLoading } from "@geiger/ui";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Textarea } from "@geiger/ui/textarea";
import { parseGuestList } from "@/lib/events/page_access/guest_list";
import { callJson } from "@/lib/messaging/post_json";

const dayTime = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// The people who may open a private event by invitation.
export function InvitedGuests({ event, canPublish }) {
  const path = `/api/events/${event.id}/invites`;
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [open, setOpen] = useState(false);
  const [guests, setGuests] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const draft = event.status === "Draft";
  const parsed = parseGuestList(guests);

  useEffect(() => {
    let alive = true;
    callJson(path, { method: "GET" }).then((res) => {
      if (!alive) return;
      setLoadFailed(Boolean(res.error));
      setInvites(res.invites || []);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [path, attempt, setLoadFailed]);

  const merge = (rows) => setInvites((list) => {
    const changed = new Map(rows.map((r) => [r.id, r]));
    const kept = list.map((r) => changed.get(r.id) || r);
    return [...rows.filter((r) => !list.some((x) => x.id === r.id)), ...kept];
  });

  const send = async (body, key) => {
    setBusy(key);
    const res = await callJson(path, { body });
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return;
    }
    merge(res.invites);
    const sent = res.invites.length - res.failed;
    if (sent) toast.success(sent === 1 ? "Invitation sent." : `${sent} invitations sent.`);
    if (res.failed) toast.warning(`${res.failed} added, but the email didn't send. Use Send again.`);
    if (key === "add") {
      setOpen(false);
      setGuests("");
      setMessage("");
    }
  };

  const withdraw = async (invite) => {
    setInvites((list) => list.filter((r) => r.id !== invite.id));
    const res = await callJson(path, { method: "DELETE", body: { id: invite.id } });
    if (res.error) {
      setInvites((list) => [invite, ...list]);
      toast.error(res.error);
    } else toast.success("Invitation withdrawn. Their link no longer works.");
  };

  const columns = [
    { key: "email", header: "Guest", render: (r) => <div className="min-w-0"><p className="truncate text-sm font-medium text-foreground">{r.name || r.email}</p>{r.name ? <p className="truncate text-xs text-text-secondary">{r.email}</p> : null}</div> },
    { key: "sent", header: "Invitation", render: (r) => <span className="text-xs text-text-secondary">{r.openedAt ? `Opened ${dayTime(r.openedAt)}` : r.sentAt ? `Emailed ${dayTime(r.sentAt)}` : "Not emailed yet"}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (canPublish ? (
        <ActionMenu
          label={`Options for ${r.name || r.email}`}
          items={[
            { icon: Send, label: "Send again", disabled: Boolean(busy), onSelect: () => send({ resend: r.id }, r.id) },
            { separator: true },
            { icon: UserMinus, label: "Withdraw", variant: "destructive", onSelect: () => withdraw(r) },
          ]}
        />
      ) : null),
    },
  ];

  return (
    <SectionCard
      title="Invited guests"
      description="Each person gets a personal link by email. People with a ticket or a place, and your team, can always open the page."
      action={canPublish ? <Button size="sm" disabled={draft} onClick={() => setOpen(true)}><MailPlus className="h-4 w-4" /> Invite guests</Button> : null}
    >
      {draft ? <p className="mb-3 text-sm text-text-secondary">Publish the event to send invitations.</p> : null}
      {loadFailed ? (
        <LoadError what="the guest list" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex justify-center py-8"><LogoLoading size={36} /></div>
      ) : invites.length ? (
        <DataTable columns={columns} data={invites} getRowKey={(r) => r.id} />
      ) : (
        <EmptyState icon={MailPlus} title="Nobody is invited yet" description="Until you invite people, only your team and guests who already have a place can open this event." />
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite guests</DialogTitle>
            <DialogDescription>They get a personal link that opens this private event.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Email addresses" hint={parsed.people.length ? `${parsed.people.length} ${parsed.people.length === 1 ? "person" : "people"}` : "One per line, or separated by commas. Names are optional: Ana Diaz <ana@example.com>"}>
              <Textarea rows={5} value={guests} onChange={(e) => setGuests(e.target.value)} />
            </Field>
            {parsed.bad.length ? <p className="text-sm text-red-700 dark:text-red-300">Not an email address: {parsed.bad.slice(0, 3).join(", ")}{parsed.bad.length > 3 ? ` and ${parsed.bad.length - 3} more` : ""}</p> : null}
            <Field label="Message (optional)">
              <Textarea rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!parsed.people.length || parsed.bad.length > 0 || busy === "add"} onClick={() => send({ guests, message }, "add")}>
              {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send invitations
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}
