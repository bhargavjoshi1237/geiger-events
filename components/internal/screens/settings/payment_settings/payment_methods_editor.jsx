"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { providerInfo } from "@geiger/pay";
import { PaymentMethodsList } from "@geiger/pay/react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { LoadError } from "@/components/internal/screens/settings/push/shared";
import { changePaymentMethods, getPaymentMethods } from "@/lib/pay/client";

// The ways buyers can pay at one provider. Each switch saves on its own, for the whole organization.
export function PaymentMethodsEditor({ projectId, provider, canManage }) {
  const [state, setState] = useState({ loading: true });
  const [pending, setPending] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getPaymentMethods(projectId, provider).then((result) => {
      if (alive) setState({ loading: false, ...result });
    });
    return () => {
      alive = false;
    };
  }, [projectId, provider, attempt]);

  async function toggle(method, on) {
    setPending(method.id);
    const result = await changePaymentMethods(projectId, provider, { [method.id]: on });
    setPending(null);
    if (result.error) {
      toast.error(result.error.message || `Couldn't change ${method.label}.`);
      return;
    }
    setState((current) => ({ ...current, methods: result.methods }));
    toast.success(`${method.label} is ${on ? "on" : "off"}`);
  }

  if (state.loading) return <LoadingArea label="Loading payment methods" />;
  if (state.error) {
    const retry = () => {
      setState({ loading: true });
      setAttempt((count) => count + 1);
    };
    return <LoadError title="Couldn't load payment methods" error={state.error} onRetry={retry} />;
  }
  return <PaymentMethodsList methods={state.methods} provider={providerInfo(provider).label} canManage={canManage} pending={pending} onToggle={toggle} />;
}
