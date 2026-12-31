"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ACCOUNT_STATUS } from "@geiger/pay";

import { useProject } from "@/context/project-context";
import {
  connectGateway,
  connectStripe,
  disconnectGateway,
  disconnectStripe,
  getPaymentSettings,
  refreshGateway,
  refreshStripe,
  setPaymentOptions,
} from "@/lib/pay/client";
import { connectResult } from "./connect_result";
import { useAccountActions } from "./use_account_actions";

const STRIPE_TOASTS = {
  [ACCOUNT_STATUS.ACTIVE]: () => toast.success("Stripe is connected."),
  [ACCOUNT_STATUS.PENDING]: () => toast("Stripe is reviewing your details. This usually takes a few minutes."),
  [ACCOUNT_STATUS.ACTION_REQUIRED]: () => toast("Stripe still needs a few details. Select Continue Setup to finish."),
  [ACCOUNT_STATUS.REJECTED]: () => toast.error("Stripe couldn't verify this account. Open the Stripe Dashboard to see why."),
};

// Stripe sends people back with ?stripe=return (finished or left) or ?stripe=refresh (the link expired); Square and PayPal with
// ?connected=<provider>, plus ?connect_error=<code> when it didn't work.
const RETURN_PARAMS = ["stripe", "connected", "connect_error"];

function readReturn() {
  if (typeof window === "undefined") return {};
  const params = new URL(window.location.href).searchParams;
  return { stripe: params.get("stripe"), provider: params.get("connected"), problem: params.get("connect_error") };
}

function sayHowItWent(back, settings) {
  if (back.stripe === "return") STRIPE_TOASTS[settings.account?.status]?.();
  if (back.stripe === "refresh") toast("Your Stripe setup link expired. Select Continue Setup to carry on.");
  if (!back.provider) return;
  const { ok, message } = connectResult(back, settings.gateways?.[back.provider]?.account);
  (ok ? toast.success : toast.error)(message);
}

// The organization's payment accounts, how this project uses them, and who may change that. Providers return people to the page
// that started connecting, so any screen can use this.
export function usePaymentSettings() {
  const { project, loading: projectLoading } = useProject();
  const projectId = project?.id || null;
  const hasOrganization = Boolean(project?.organization_id);
  const [state, setState] = useState({ loading: true, settings: null, error: null });
  const [back] = useState(readReturn);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!back.stripe && !back.provider) return;
    const url = new URL(window.location.href);
    for (const name of RETURN_PARAMS) url.searchParams.delete(name);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [back]);

  useEffect(() => {
    if (!projectId || !hasOrganization) return;
    let alive = true;
    getPaymentSettings(projectId, { refresh: back.stripe === "return" }).then((result) => {
      if (!alive) return;
      if (result.error) {
        setState({ loading: false, settings: null, error: result.error });
        return;
      }
      setState({ loading: false, settings: result, error: null });
      if (attempt === 0) sayHowItWent(back, result);
    });
    return () => {
      alive = false;
    };
  }, [projectId, hasOrganization, back, attempt]);

  const retry = () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    setAttempt((count) => count + 1);
  };

  const patchSettings = useCallback(
    (change) =>
      setState((current) => (current.settings ? { ...current, settings: { ...current.settings, ...change(current.settings) } } : current)),
    [],
  );
  const setGateway = (provider) => (account) =>
    patchSettings(({ gateways }) => ({ gateways: { ...gateways, [provider]: { ...gateways[provider], account } } }));
  const gateway = (provider, label) => ({
    label,
    connect: () => connectGateway(projectId, provider),
    refresh: () => refreshGateway(projectId, provider),
    disconnect: () => disconnectGateway(projectId, provider),
    onAccount: setGateway(provider),
  });

  const stripe = useAccountActions({
    label: "Stripe",
    connect: (country) => connectStripe(projectId, { country }),
    refresh: () => refreshStripe(projectId),
    disconnect: () => disconnectStripe(projectId),
    onAccount: (account) => patchSettings(() => ({ account })),
  });
  const square = useAccountActions(gateway("square", "Square"));
  const paypal = useAccountActions(gateway("paypal", "PayPal"));

  // `changes` holds any of demoMode, cardProvider and paypal. Resolves to false when nothing was saved.
  async function changeOptions(changes, message) {
    const result = await setPaymentOptions(projectId, changes);
    if (result.error) {
      toast.error(result.error.message);
      return false;
    }
    patchSettings(() => result);
    toast.success(message);
    return true;
  }

  return { ...state, projectId, noOrganization: !projectLoading && !hasOrganization, retry, actions: { stripe, square, paypal }, changeOptions };
}
