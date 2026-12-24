"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { postTo } from "@/lib/messaging/post_json";
import { GuestNotice } from "./guest_shell";

const WHAT = { email: "marketing emails", sms: "marketing texts", whatsapp: "WhatsApp messages", push: "notifications" };

export function UnsubscribeCard({ id, organizer, address, channel, alreadyOut }) {
  const [out, setOut] = useState(alreadyOut);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const what = WHAT[channel] || "messages";

  const save = async (optOut) => {
    setBusy(true);
    setError("");
    const res = await postTo(`/e/m/${id}/preferences`, { optOut });
    setBusy(false);
    if (res.error) setError(res.error);
    else if (res.ok === false && !optOut) setError("This address can't be added back from here.");
    else setOut(optOut);
  };

  return (
    <div className="space-y-5">
      {out ? (
        <GuestNotice title="You're unsubscribed">
          {organizer} won&apos;t send {what} to {address} any more. You&apos;ll still get emails about bookings you make yourself, like tickets and refunds.
        </GuestNotice>
      ) : (
        <GuestNotice title={`Stop ${what} from ${organizer}?`}>
          This is for {address}. You&apos;ll still get emails about bookings you make yourself, like tickets and refunds.
        </GuestNotice>
      )}
      <Button variant={out ? "outline" : "default"} disabled={busy} onClick={() => save(!out)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {out ? "That was a mistake, keep me on the list" : "Unsubscribe"}
      </Button>
      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
    </div>
  );
}
