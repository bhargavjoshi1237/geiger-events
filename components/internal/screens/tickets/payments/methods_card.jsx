"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PaymentMethodsList } from "@geiger/pay/react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { LoadError } from "@/components/internal/screens/settings/push/shared";
import { getPaymentMethods, setPaymentMethod } from "@/lib/pay/client";

// Each switch saves on its own, straight to the organization's Stripe account.
export function MethodsCard({ projectId, canManage }) {
  const [state, setState] = useState({ loading: true });
  const [pending, setPending] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getPaymentMethods(projectId).then((result) => {
      if (alive) setState({ loading: false, ...result });
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt]);

  async function toggle(method, on) {
    setPending(method.id);
    const result = await setPaymentMethod(projectId, method.id, on);
    setPending(null);
    if (result.error) {
      toast.error(result.error.message || `Couldn't change ${method.label}.`);
      return;
    }
    setState((current) => ({ ...current, methods: result.methods }));
    toast.success(`${method.label} is ${on ? "on" : "off"}`);
  }

  let body;
  if (state.loading) body = <LoadingArea label="Loading payment methods" />;
  else if (state.error) {
    const retry = () => {
      setState({ loading: true });
      setAttempt((count) => count + 1);
    };
    body = <LoadError title="Couldn't load payment methods" error={state.error} onRetry={retry} />;
  } else {
    body = <PaymentMethodsList methods={state.methods} canManage={canManage} pending={pending} onToggle={toggle} />;
  }

  return (
    <SectionCard
      title="Payment methods"
      description="Saved on your Stripe account, so they apply to every Geiger app. Buyers only see the ones that work in their country and currency."
    >
      {body}
    </SectionCard>
  );
}
