"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Banknote, Lock } from "lucide-react";
import { PayoutsView } from "@geiger/pay/react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { LoadError } from "@/components/internal/screens/settings/push/shared";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { getPayouts } from "@/lib/pay/client";

function Payouts({ projectId }) {
  const { setTab } = useWorkspaceUrl();
  const [state, setState] = useState({ loading: true });
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getPayouts(projectId).then((result) => {
      if (alive) setState(result.error ? { error: result.error } : { data: result });
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt]);

  async function loadMore() {
    setLoadingMore(true);
    const result = await getPayouts(projectId, state.data.payouts.at(-1).id);
    setLoadingMore(false);
    if (result.error) {
      toast.error(result.error.message || "Couldn't load more payouts.");
      return;
    }
    setState(({ data }) => ({
      data: { ...data, payouts: [...data.payouts, ...result.payouts], hasMore: result.hasMore },
    }));
  }

  if (state.loading) return <LoadingArea label="Loading payouts" />;
  if (state.error?.code === "account_not_connected") {
    return (
      <SectionEmpty
        icon={Banknote}
        title="Connect Stripe to see payouts"
        description="Ticket money goes to your organization's own Stripe account, which pays it into your bank."
        actionLabel="Open Payments & Methods"
        onAction={() => setTab("Payments & Methods")}
      />
    );
  }
  if (state.error?.code === "forbidden") {
    return (
      <SectionEmpty
        icon={Lock}
        title="Only organization owners can see payouts"
        description="They show the whole organization's balance and bank account, not just this project's."
      />
    );
  }
  if (state.error) {
    const retry = () => {
      setState({ loading: true });
      setAttempt((count) => count + 1);
    };
    return <LoadError title="Couldn't load payouts" error={state.error} onRetry={retry} />;
  }
  return (
    <PayoutsView
      data={state.data}
      onMore={loadMore}
      loadingMore={loadingMore}
      empty={
        <SectionEmpty
          compact
          icon={Banknote}
          title="No payouts yet"
          description="Your first payout appears here once Stripe sends it to your bank."
        />
      }
    />
  );
}

export function PayoutsScreen() {
  const { project, loading } = useProject();
  let body = <LoadingArea label="Loading payouts" />;
  if (project?.organization_id) body = <Payouts key={project.id} projectId={project.id} />;
  else if (!loading) {
    body = (
      <SectionEmpty
        icon={Banknote}
        title="No organization for this project"
        description="Payouts belong to an organization. Open a project that belongs to one."
      />
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Payouts"
        description="Your organization's Stripe balance and what has been paid into its bank account, across every Geiger app."
      />
      {body}
    </MainScreenWrapper>
  );
}

export default PayoutsScreen;
