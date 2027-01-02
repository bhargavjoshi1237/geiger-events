"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { portalFetch } from "@/lib/portal/portal_fetch";

const PATH = "/api/portal/membership/renewal";

async function call(init) {
  try {
    const res = await portalFetch(PATH, init);
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...data } : { ok: false, error: data.error };
  } catch (e) {
    console.error("[membership.renewal]", e);
    return { ok: false };
  }
}

const note = ({ autoRenew, renewalFailed }) => {
  if (!autoRenew) return "Won't renew. You won't be charged again.";
  return renewalFailed ? "Your last renewal payment failed. We'll try your card again." : "Renews by card when it ends.";
};

// A member's own switch for a membership that renews by card. Shows nothing for one that doesn't.
export function MemberRenewal({ membershipId, onChanged }) {
  const [renewal, setRenewal] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    call().then((res) => {
      if (!alive) return;
      setRenewal(res.memberships?.[membershipId] || null);
      setError(res.ok ? "" : res.error || "We couldn't check whether this membership renews.");
    });
    return () => {
      alive = false;
    };
  }, [membershipId]);

  const change = async (renew) => {
    setBusy(true);
    const res = await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ membershipId, renew }) });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || `We couldn't ${renew ? "restart" : "stop"} the renewal. Please try again.`);
      return;
    }
    setRenewal({ autoRenew: renew, renewalFailed: renewal.renewalFailed, canRestart: !renew });
    toast.success(renew ? "Renewal restarted. Your card is charged when this period ends." : "Renewal stopped. You keep your membership until it ends.");
    onChanged?.();
  };

  if (error) return <p role="alert" className="mt-3 border-t border-border pt-3 text-xs text-text-secondary">{error}</p>;
  if (!renewal) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <p className="text-xs text-text-secondary">{note(renewal)}</p>
      {renewal.autoRenew || renewal.canRestart ? (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => change(!renewal.autoRenew)} className="border-border bg-surface-card text-foreground hover:bg-surface-hover">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {renewal.autoRenew ? "Stop renewal" : "Restart renewal"}
        </Button>
      ) : null}
    </div>
  );
}
