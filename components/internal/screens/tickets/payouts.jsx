"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Banknote, Lock } from "lucide-react";
import { providerInfo } from "@geiger/pay";
import { PayoutsView } from "@geiger/pay/react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader, SectionEmpty, SegmentedTabs } from "@/components/internal/shared/screen_kit";
import { isConnected } from "@/components/internal/screens/settings/payment_settings/status";
import { LoadError } from "@/components/internal/screens/settings/push/shared";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { getPaymentSettings, getPayouts } from "@/lib/pay/client";

const labelOf = (provider) => providerInfo(provider).label;

function ConnectFirst({ description }) {
  const { setTab } = useWorkspaceUrl();
  return (
    <SectionEmpty
      icon={Banknote}
      title="Connect an account to see payouts"
      description={description || "Ticket money goes to your organization's own account, which pays it into your bank."}
      actionLabel="Open Payments & Methods"
      onAction={() => setTab("Payments & Methods")}
    />
  );
}

// The balance and payouts at one provider.
function ProviderPayouts({ projectId, provider }) {
  const [state, setState] = useState({ loading: true });
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getPayouts(projectId, provider).then((result) => {
      if (alive) setState(result.error ? { error: result.error } : { data: result });
    });
    return () => {
      alive = false;
    };
  }, [projectId, provider, attempt]);

  async function loadMore() {
    setLoadingMore(true);
    const result = await getPayouts(projectId, provider, state.data.payouts.at(-1).id);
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
  if (state.error?.code === "account_not_connected") return <ConnectFirst />;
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
          description={`Your first payout appears here once ${labelOf(provider)} sends it to your bank.`}
        />
      }
    />
  );
}

// The providers that are connected, the one that takes this project's cards first.
function connectedTo({ account, gateways, cardProvider }) {
  const list = [
    ["stripe", account],
    ["square", gateways?.square?.account],
  ];
  return list
    .filter(([, item]) => isConnected(item))
    .map(([provider]) => provider)
    .sort((a, b) => Number(b === cardProvider) - Number(a === cardProvider));
}

function Payouts({ projectId }) {
  const [state, setState] = useState({ loading: true });
  const [chosen, setChosen] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getPaymentSettings(projectId).then((result) => {
      if (alive) setState(result.error ? { error: result.error } : { settings: result });
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt]);

  if (state.loading) return <LoadingArea label="Loading payouts" />;
  if (state.error) {
    const retry = () => {
      setState({ loading: true });
      setAttempt((count) => count + 1);
    };
    return <LoadError title="Couldn't load payouts" error={state.error} onRetry={retry} />;
  }

  const providers = connectedTo(state.settings);
  const onPaypal = isConnected(state.settings.gateways?.paypal?.account);
  const provider = providers.includes(chosen) ? chosen : providers[0];
  if (!provider) {
    return <ConnectFirst description={onPaypal ? "PayPal and Venmo money stays in your PayPal balance until you move it from PayPal. Connect an account for cards to see its payouts here." : ""} />;
  }
  return (
    <>
      {providers.length > 1 ? (
        <SegmentedTabs className="w-fit sm:w-fit" value={provider} onChange={setChosen} tabs={providers.map((id) => ({ value: id, label: labelOf(id) }))} />
      ) : null}
      <ProviderPayouts key={provider} projectId={projectId} provider={provider} />
      {onPaypal ? (
        <p className="text-xs text-text-secondary">PayPal and Venmo money isn&apos;t listed here. It stays in your PayPal balance until you move it from PayPal.</p>
      ) : null}
    </>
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
        description="Your organization's balance and what has been paid into its bank account, across every Geiger app."
      />
      {body}
    </MainScreenWrapper>
  );
}

export default PayoutsScreen;
