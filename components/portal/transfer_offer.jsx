"use client";

import React, { useState } from "react";
import Image from "next/image";
import { Armchair, CalendarDays, Loader2, MapPin, Ticket } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { portalFetch, portalPostJson, portalUrl } from "@/lib/portal/portal_fetch";
import { fmtDay } from "./portal_kit";

function until({ expiresAt, event }) {
  const parts = { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  try {
    return new Date(expiresAt).toLocaleString("en-US", { ...parts, timeZone: event?.timezone || "UTC" });
  } catch {
    return new Date(expiresAt).toLocaleString("en-US", { ...parts, timeZone: "UTC" });
  }
}

// What the page says for each state the offer can be in.
function words(offer) {
  const { from, toEmail, status, declinedBy } = offer;
  switch (status) {
    case "Offered":
      return { title: `${from} is sending you a ticket`, text: `Accept it by ${until(offer)}. After that it stays with ${from}. It costs you nothing.` };
    case "Pending":
      return { title: "You accepted this ticket", text: `The organiser has to approve the transfer. We'll email ${toEmail} when they've answered.` };
    case "Completed":
      return { title: "This ticket is yours", text: `It's in the account for ${toEmail}, with the code to show at the door. We've also sent the code to that address.` };
    case "Declined":
      return declinedBy === "organiser"
        ? { title: "The organiser declined this transfer", text: `The ticket stays with ${from}.` }
        : { title: "You declined this ticket", text: `It stays with ${from}. If you've changed your mind, ask them to send it again.` };
    case "Cancelled":
      return { title: `${from} took this ticket back`, text: "The transfer was cancelled before you accepted it. You don't need to do anything." };
    case "Expired":
      return { title: "This offer has expired", text: `It wasn't accepted in time, so the ticket is still with ${from}. Ask them to send it again.` };
    default:
      return { title: "This ticket is no longer valid", text: "The order it belongs to was cancelled or refunded." };
  }
}

function Detail({ icon: Icon, children }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-foreground">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

// Where the new holder goes once the ticket is theirs: their account, or the sign-in page with their address filled in.
function SeeTicket({ toEmail, signedInAs }) {
  const [busy, setBusy] = useState(false);
  const mine = signedInAs.toLowerCase() === toEmail.toLowerCase();
  const login = portalUrl(`/login?email=${encodeURIComponent(toEmail)}`);
  const switchAccount = async () => {
    setBusy(true);
    await portalFetch("/api/portal/logout", { method: "POST" }).catch(() => {});
    window.location.href = login;
  };
  if (signedInAs && !mine) {
    return (
      <div className="space-y-3">
        <p className="break-words text-sm text-text-secondary">You&apos;re signed in as {signedInAs}. Sign in with {toEmail} to see this ticket.</p>
        <Button type="button" disabled={busy} onClick={switchAccount} className="w-full">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Switch account
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Button asChild className="w-full">
        <a href={mine ? portalUrl("/members?tab=tickets") : login}>{mine ? "See your ticket" : "Sign in to see your ticket"}</a>
      </Button>
      {mine ? null : <p className="text-xs text-text-secondary">First time here? Enter your email and we&apos;ll send you a link to set a password.</p>}
    </div>
  );
}

function Offer({ token, offer: first, signedInAs }) {
  const [offer, setOffer] = useState(first);
  const [busy, setBusy] = useState("");
  const { title, text } = words(offer);
  const { event, ticket } = offer;

  const answer = async (accept) => {
    setBusy(accept ? "accept" : "decline");
    const { ok, data } = await portalPostJson("/api/portal/transfer/answer", { token, accept });
    setBusy("");
    if (ok) setOffer((o) => ({ ...o, status: data.status, declinedBy: "holder" }));
    else toast.error(data.error || "Something went wrong. Please try again.");
  };

  return (
    <>
      <div className="space-y-2">
        <h1 className="break-words text-xl font-semibold text-foreground">{title}</h1>
        <p className="break-words text-sm text-text-secondary">{text}</p>
      </div>
      {event ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface-card p-4">
          <p className="break-words text-base font-semibold text-foreground">{event.name}</p>
          <ul className="space-y-2">
            <Detail icon={Ticket}>{ticket.quantity > 1 ? `${ticket.quantity} × ${ticket.name}` : ticket.name}</Detail>
            {ticket.seatLabel ? <Detail icon={Armchair}>{ticket.seatLabel}</Detail> : null}
            {event.date ? <Detail icon={CalendarDays}>{[fmtDay(event.date), event.time].filter(Boolean).join(" · ")}</Detail> : null}
            {event.place ? <Detail icon={MapPin}>{event.place}</Detail> : null}
          </ul>
        </div>
      ) : null}
      {offer.status === "Offered" ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="button" disabled={Boolean(busy)} onClick={() => answer(true)} className="flex-1">
              {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Accept the ticket
            </Button>
            <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => answer(false)} className="flex-1">
              {busy === "decline" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} No, thanks
            </Button>
          </div>
          <p className="break-words text-xs text-text-secondary">You don&apos;t need an account to accept. The ticket goes to {offer.toEmail}.</p>
        </div>
      ) : null}
      {offer.status === "Completed" ? <SeeTicket toEmail={offer.toEmail} signedInAs={signedInAs} /> : null}
    </>
  );
}

// The page behind a ticket offer's email, for someone who may never have used Geiger Events.
export function TransferOffer({ token, offer, problem = "", signedInAs = "" }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-5 py-12">
        <Image src={portalUrl("/logo1.svg")} alt="Geiger Events" width={36} height={22} className="invert dark:invert-0" priority />
        {offer ? (
          <Offer token={token} offer={offer} signedInAs={signedInAs} />
        ) : (
          <div className="space-y-2">
            <h1 className="text-xl font-semibold text-foreground">{problem ? "Something went wrong" : "This link isn't valid"}</h1>
            <p className="text-sm text-text-secondary">{problem || "A newer email may have replaced it. Open the latest one, or ask the person who sent you the ticket."}</p>
          </div>
        )}
      </main>
    </div>
  );
}

export default TransferOffer;
