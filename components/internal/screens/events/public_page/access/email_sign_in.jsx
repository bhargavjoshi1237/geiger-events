"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { postJson } from "@/lib/messaging/post_json";

// Signs an attendee in with a code sent to their address. `onDone(email)` runs once they're in.
export function EmailSignIn({ eventId, initialEmail = "", onDone, buttonStyle }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const post = async (body) => {
    setBusy(true);
    setError("");
    const res = await postJson(`/api/e/${eventId}/signin`, body);
    setBusy(false);
    if (res.error) setError(res.error);
    return !res.error;
  };

  const sendCode = async () => {
    if (await post({ email })) {
      setSent(true);
      setCode("");
      toast.success("Code sent.");
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!sent) await sendCode();
    else if (await post({ email, code })) onDone?.(email.trim().toLowerCase());
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {sent ? (
        <>
          <label htmlFor="signin-code" className="block text-sm font-medium text-foreground">Enter the code we sent to {email}</label>
          <Input id="signin-code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="6-digit code" autoFocus required className="h-11" />
        </>
      ) : (
        <>
          <label htmlFor="signin-email" className="block text-sm font-medium text-foreground">Your email address</label>
          <Input id="signin-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="name@email.com" required className="h-11" />
        </>
      )}
      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      <Button type="submit" disabled={busy} style={buttonStyle} className="h-11 w-full">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {sent ? "Continue" : "Email Me A Code"}
      </Button>
      {sent ? (
        <div className="flex justify-between text-xs text-text-secondary">
          <button type="button" className="hover:text-foreground" onClick={() => setSent(false)}>Use Another Address</button>
          <button type="button" className="hover:text-foreground" disabled={busy} onClick={sendCode}>Send A New Code</button>
        </div>
      ) : null}
    </form>
  );
}
