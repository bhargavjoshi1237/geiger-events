"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { portalFetch } from "@/lib/portal/portal_fetch";

const PATH = "/api/portal/membership/cancel";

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

// A member's own switch for a membership that renews by card. Shows nothing for one that doesn't.
export function MemberRenewal({ membershipId }) {
  const [renewal, setRenewal] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    call().then((res) => alive && setRenewal(res.memberships?.[membershipId] || null));
    return () => {
      alive = false;
    };
  }, [membershipId]);

  const stop = async () => {
    setBusy(true);
    const res = await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ membershipId }) });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || "We couldn't stop the renewal. Please try again.");
      return;
    }
    setRenewal({ autoRenew: false });
    toast.success("Renewal stopped. You keep your membership until it ends.");
  };

  if (!renewal) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <p className="text-xs text-text-secondary">
        {!renewal.autoRenew ? "Won't renew. You won't be charged again." : renewal.renewalFailed ? "Your last renewal payment failed. We'll try your card again." : "Renews by card when it ends."}
      </p>
      {renewal.autoRenew ? (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={stop} className="border-border bg-surface-card text-foreground hover:bg-surface-hover">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Stop renewal
        </Button>
      ) : null}
    </div>
  );
}
