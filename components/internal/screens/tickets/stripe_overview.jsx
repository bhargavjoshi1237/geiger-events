"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, Wallet } from "lucide-react";
import { ACCOUNT_STATUS } from "@geiger/pay";
import { LoadingArea } from "@geiger/ui";
import { Button } from "@geiger/ui/button";

import { EmptyState, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { getPayOverview } from "@/lib/pay/client";

const NOT_READY = {
  [ACCOUNT_STATUS.ACTION_REQUIRED]: ["Finish setting up Stripe", "Stripe still needs a few details before you can take payments."],
  [ACCOUNT_STATUS.PENDING]: ["Stripe is checking your details", "This usually takes a few minutes, sometimes a couple of days."],
  [ACCOUNT_STATUS.REJECTED]: ["Stripe couldn't verify this account", "Open your Stripe dashboard to see what they need."],
};

// Loads one view of the connected Stripe account, and stands in for it while there is no account to read.
export function StripeOverview({ view, notConnected, children }) {
  const { projectId } = useProject();
  const { setTab } = useWorkspaceUrl();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    getPayOverview(projectId, view).then((res) => {
      if (!alive) return;
      setData(res.error ? null : res);
      setLoadFailed(Boolean(res.error));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, view, attempt, setLoadFailed]);

  if (loadFailed) return <LoadError what="your Stripe account" onRetry={retryLoad} />;
  if (loading || !data) return <LoadingArea panel label="Loading from Stripe" />;

  if (!data.ready) {
    const [title, description] = NOT_READY[data.status] || ["No Stripe account connected", notConnected];
    return (
      <div className="rounded-xl border border-border bg-surface-subtle">
        <EmptyState
          icon={Wallet}
          title={title}
          description={data.canManage ? description : `${description} An organization owner can do this.`}
          action={
            <Button variant="outline" onClick={() => setTab("Payments")}>
              Open payment settings <ArrowRight className="h-4 w-4" />
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {data.demoMode ? (
        <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">
          Demo mode is on, so ticket sales use test cards and no money reaches this account.
        </p>
      ) : null}
      {children(data)}
    </div>
  );
}
