"use client";

import React, { useEffect, useState } from "react";

import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@geiger/ui/dialog";

import { EmailSignIn } from "../access/email_sign_in";
import { RsvpDone, rsvpManageUrl } from "./rsvp_done";
import { RsvpForm } from "./rsvp_form";

// The RSVP window on an event people answer instead of buying. `known` is what the server recognised about a signed-in guest.
export function RsvpDialog({ open, onClose, event, live, accent, daConfig, known }) {
  const [result, setResult] = useState(null);
  const close = () => {
    onClose();
    setResult(null);
  };
  const answered = known?.registration;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{result ? event.name : `RSVP to ${event.name}`}</DialogTitle>
          <DialogDescription className={result ? "sr-only" : undefined}>{result ? "Your answer is saved." : "Tell the organizer whether you're coming."}</DialogDescription>
        </DialogHeader>
        {result ? (
          <RsvpDone event={event} result={result} onClose={close} />
        ) : answered ? (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">You&apos;ve already answered with {answered.email}.</p>
            <Button asChild className="w-full"><a href={rsvpManageUrl(event.id, answered.token)}>See Or Change Your Answer</a></Button>
          </div>
        ) : (
          <RsvpForm key={known?.prefill?.email || "new"} event={event} daConfig={daConfig} live={live} accent={accent} initial={known?.prefill || {}} onDone={setResult} />
        )}
      </DialogContent>
    </Dialog>
  );
}

// Asks for a sign-in first when the event wants one, then runs what the guest clicked. Also learns who a returning guest is.
export function useBookingGate({ event, live }) {
  const [known, setKnown] = useState(null);
  const [waiting, setWaiting] = useState(null);
  const asks = live && Boolean(event.access?.requireSignin);
  const wanted = live && (asks || event.registrationForm?.autofill !== false);

  const learn = React.useCallback(async () => {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/e/${event.id}/register`, { cache: "no-store" });
      const data = res.ok ? await res.json() : { signedIn: false };
      setKnown(data);
      return data;
    } catch (e) {
      console.error("[e.known]", e);
      return { signedIn: false };
    }
  }, [event.id]);

  useEffect(() => {
    if (wanted && event.id) Promise.resolve().then(learn);
  }, [wanted, event.id, learn]);

  const run = async (action) => {
    if (!asks) return action();
    const who = known?.signedIn ? known : await learn();
    if (who.signedIn) return action();
    setWaiting(() => action);
    return undefined;
  };

  const dialog = (
    <Dialog open={Boolean(waiting)} onOpenChange={(open) => !open && setWaiting(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sign in to continue</DialogTitle>
          <DialogDescription>The organizer asks everyone to confirm their email address before booking.</DialogDescription>
        </DialogHeader>
        <EmailSignIn
          eventId={event.id}
          onDone={async () => {
            await learn();
            const action = waiting;
            setWaiting(null);
            action?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
  return { run, dialog, known };
}
