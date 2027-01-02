"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { RsvpDone } from "@/components/internal/screens/events/public_page/rsvp/rsvp_done";
import { RsvpForm } from "@/components/internal/screens/events/public_page/rsvp/rsvp_form";
import { getPublicDietaryConfig } from "@/lib/supabase/dietary";
import { postRegistration } from "@/lib/supabase/registrations";

const STATUS = {
  Confirmed: "You're going.",
  "Checked-in": "You're checked in.",
  Maybe: "You said maybe. This doesn't hold a place.",
  Pending: "Your request is with the organizer.",
  Waitlisted: "You're on the waitlist.",
  Declined: "The organizer couldn't offer you a place this time.",
  Cancelled: "You're not going.",
};

export default function ManageRsvp({ event, token, when, where, closed, canChange, sells, bookUrl, offer, guest }) {
  const [result, setResult] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [daConfig, setDaConfig] = useState(null);

  useEffect(() => {
    if (!event.dietaryInquiry?.attach) return undefined;
    let alive = true;
    getPublicDietaryConfig(event.projectId).then((config) => alive && setDaConfig(config));
    return () => {
      alive = false;
    };
  }, [event.projectId, event.dietaryInquiry?.attach]);

  // Claiming and giving up send only the answer; everything else about the guest stays as it was.
  const answer = async (response) => {
    setBusy(true);
    setError("");
    const res = await postRegistration(event.id, { ...guest.initial, response, token });
    setBusy(false);
    if (res.ok) setResult({ ...res, email: guest.initial.email });
    else setError(res.error);
  };

  if (result) return <RsvpDone event={event} result={result} showManage={false} />;

  const settled = ["Declined", "Checked-in"].includes(guest.status);
  const active = ["Confirmed", "Maybe", "Pending", "Waitlisted"].includes(guest.status);
  const editable = canChange && !closed && !settled && !sells;
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{event.name}</h1>
        {when ? <p className="text-sm text-text-secondary">{when}</p> : null}
        {where ? <p className="text-sm text-text-secondary">{where}</p> : null}
      </div>

      {offer ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface-card p-4">
          <p className="text-sm font-medium text-foreground">{sells ? "Tickets are available again" : "A place is being held for you"}</p>
          <p className="text-sm text-text-secondary">{sells ? `Book by ${offer.until}. Tickets go to whoever books first.` : `Claim it by ${offer.until}, or it goes to the next person in line.`}</p>
          <div className="flex flex-wrap gap-2">
            {sells ? (
              <Button asChild><a href={bookUrl}>Book Your Ticket <ArrowRight className="h-4 w-4" /></a></Button>
            ) : (
              <Button disabled={busy} onClick={() => answer("yes")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Claim My Place</Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => answer("no")}>I Can&apos;t Go</Button>
          </div>
        </div>
      ) : (
        <p className="text-sm font-medium text-foreground">
          {STATUS[guest.status] || guest.status}{guest.status === "Waitlisted" && guest.position ? ` You're number ${guest.position} in line.` : ""}
        </p>
      )}

      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}

      {offer || settled ? null : !canChange ? (
        <p className="text-sm text-text-secondary">The organizer has turned off changes. Contact them if your plans have changed.</p>
      ) : editable && editing ? (
        <RsvpForm event={event} daConfig={daConfig} token={token} initial={guest.initial} onDone={(res) => setResult({ ...res, email: guest.initial.email })} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {editable ? <Button onClick={() => setEditing(true)}>Change My Answer</Button> : null}
          {active && closed !== "ended" ? <Button variant="outline" disabled={busy} onClick={() => answer("no")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} I Can&apos;t Go</Button> : null}
          {closed ? <p className="w-full text-sm text-text-secondary">{closed === "ended" ? "This event has ended." : active ? "Changes have closed, but you can still give up your place." : "RSVPs have closed."}</p> : null}
        </div>
      )}
      {sells && guest.status === "Confirmed" ? <p className="text-sm text-text-secondary">Ticket changes and refunds are on your order, not here.</p> : null}
    </div>
  );
}
