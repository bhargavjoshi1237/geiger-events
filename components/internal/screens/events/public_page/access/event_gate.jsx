"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Lock } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { LogoLoading } from "@geiger/ui";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { setVisitPass } from "@/lib/events/page_access/visit_pass";
import { postJson } from "@/lib/messaging/post_json";
import { getEvent } from "@/lib/supabase/events";

import { EmailSignIn } from "./email_sign_in";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const PROBLEM = "We couldn't open this event. Check your connection and try again.";

// What a visitor sees in place of a password-protected or private event. The server decides; `onOpen` gets the event once it's allowed.
export function EventGate({ id, lock, onOpen }) {
  const [state, setState] = useState("checking");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [turnedAway, setTurnedAway] = useState("");

  const enter = useCallback(async (answer) => {
    setVisitPass(answer.pass);
    const event = await getEvent(id);
    if (event && !event.locked) onOpen(event);
    else setState("failed");
  }, [id, onOpen]);

  const check = useCallback(async () => {
    try {
      const url = new URL(window.location.href);
      const invite = url.searchParams.get("invite");
      const res = await fetch(`${BASE}/api/e/${id}/access`, { cache: "no-store" });
      let answer = await res.json();
      if (!res.ok) throw new Error(answer.error);
      if (invite) {
        url.searchParams.delete("invite");
        window.history.replaceState({}, "", `${url.pathname}${url.search}`);
        if (!answer.open) {
          const opened = await postJson(`/api/e/${id}/access`, { invite });
          if (opened.open) answer = opened;
          else if (answer.lock === "private") setError(opened.error || "");
        }
      }
      if (answer.open) await enter(answer);
      else setState(answer.lock || lock);
      return answer;
    } catch (e) {
      console.error("[e.gate]", e);
      setState("failed");
      return null;
    }
  }, [id, lock, enter]);

  useEffect(() => {
    Promise.resolve().then(check);
  }, [check]);

  const submitPassword = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const answer = await postJson(`/api/e/${id}/access`, { password });
    if (answer.open) await enter(answer);
    else setError(answer.error || PROBLEM);
    setBusy(false);
  };

  const signedIn = async (email) => {
    setError("");
    setTurnedAway("");
    const answer = await check();
    if (answer && !answer.open) setTurnedAway(email);
  };

  if (state === "checking") {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <LogoLoading size={80} label="Opening the event" />
      </div>
    );
  }

  return (
    <GuestShell>
      <meta name="robots" content="noindex" />
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-card text-text-secondary">
        <Lock className="h-5 w-5" />
      </div>
      {state === "password" ? (
        <form onSubmit={submitPassword} className="space-y-5">
          <GuestNotice title="This event needs a password">Enter the password the organizer gave you.</GuestNotice>
          <div className="space-y-2">
            <label htmlFor="event-password" className="block text-sm font-medium text-foreground">Password</label>
            <Input id="event-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required className="h-11" />
            {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
          </div>
          <Button type="submit" disabled={busy} className="h-11 w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Open the event
          </Button>
        </form>
      ) : state === "private" ? (
        <div className="space-y-5">
          <GuestNotice title="This event is private">
            It opens for invited guests, ticket holders and the event team. Use the link in your invitation, or confirm the address you were invited or booked with.
          </GuestNotice>
          {turnedAway ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{turnedAway} isn&apos;t on the list for this event. Contact the organizer if it should be.</p> : null}
          {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
          <EmailSignIn eventId={id} onDone={signedIn} />
        </div>
      ) : (
        <div className="space-y-5">
          <GuestNotice title="Couldn't open this event">{PROBLEM}</GuestNotice>
          <Button className="h-11 w-full" onClick={() => { setState("checking"); check(); }}>Try again</Button>
        </div>
      )}
    </GuestShell>
  );
}
