"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ACCOUNT_STATUS } from "@geiger/pay";

import { useProject } from "@/context/project-context";
import { getPaymentSettings, setDemoMode } from "@/lib/pay/client";
import { useStripeActions } from "./use_stripe_actions";

const RETURN_TOASTS = {
  [ACCOUNT_STATUS.ACTIVE]: () => toast.success("Stripe is connected."),
  [ACCOUNT_STATUS.PENDING]: () => toast("Stripe is reviewing your details. This usually takes a few minutes."),
  [ACCOUNT_STATUS.ACTION_REQUIRED]: () => toast("Stripe still needs a few details. Select Continue setup to finish."),
  [ACCOUNT_STATUS.REJECTED]: () => toast.error("Stripe couldn't verify this account. Open the Stripe Dashboard to see why."),
};

// Stripe sends people back with ?stripe=return (finished or left) or ?stripe=refresh (the link expired).
function readStripeStep() {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get("stripe");
}

// The project's payment settings: the Stripe account, demo mode and who may change them. Any screen that uses this can start Stripe's
// setup and picks up where it left off, as Stripe sends people back to the page they came from.
export function usePaymentSettings() {
  const { project, loading: projectLoading } = useProject();
  const projectId = project?.id || null;
  const hasOrganization = Boolean(project?.organization_id);
  const [state, setState] = useState({ loading: true, settings: null, error: null });
  const [stripeStep] = useState(readStripeStep);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!stripeStep) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("stripe");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [stripeStep]);

  useEffect(() => {
    if (!projectId || !hasOrganization) return;
    let alive = true;
    getPaymentSettings(projectId, { refresh: stripeStep === "return" }).then((result) => {
      if (!alive) return;
      if (result.error) {
        setState({ loading: false, settings: null, error: result.error });
        return;
      }
      setState({ loading: false, settings: result, error: null });
      if (attempt > 0) return;
      if (stripeStep === "return") RETURN_TOASTS[result.account?.status]?.();
      if (stripeStep === "refresh") toast("Your Stripe setup link expired. Select Continue Setup to carry on.");
    });
    return () => {
      alive = false;
    };
  }, [projectId, hasOrganization, stripeStep, attempt]);

  const retry = () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    setAttempt((count) => count + 1);
  };

  const patchSettings = useCallback(
    (patch) =>
      setState((current) => (current.settings ? { ...current, settings: { ...current.settings, ...patch } } : current)),
    [],
  );
  const stripe = useStripeActions(projectId, (account) => patchSettings({ account }));

  async function changeDemoMode(next) {
    const result = await setDemoMode(projectId, next);
    if (result.error) {
      toast.error(result.error.message);
      return false;
    }
    patchSettings({ demoMode: result.demoMode });
    toast.success(result.demoMode ? "Demo mode is on" : "Demo mode is off");
    return true;
  }

  return { ...state, projectId, noOrganization: !projectLoading && !hasOrganization, retry, stripe, changeDemoMode };
}
