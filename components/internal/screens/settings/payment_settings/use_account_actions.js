"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

// Connect hands off to the provider's own site; refresh and disconnect hand the new account summary to `onAccount`.
// `connect`, `refresh` and `disconnect` are the calls to make, resolving to { url }, or to an account; or to { error }.
export function useAccountActions({ label, connect, refresh, disconnect, onAccount }) {
  const [isPending, startTransition] = useTransition();
  const [pendingAction, setPendingAction] = useState(null);

  function run(name, action, onResult) {
    setPendingAction(name);
    startTransition(async () => {
      const result = await action();
      if (result?.error) toast.error(result.error.message || "Something went wrong.");
      else onResult(result);
    });
  }

  return {
    isPending,
    busy: (name) => isPending && pendingAction === name,
    connect: (input) =>
      run("connect", () => connect(input), (result) => {
        if (result?.url) window.location.assign(result.url);
      }),
    refresh: () => run("refresh", refresh, onAccount),
    disconnect: (onDone) =>
      run("disconnect", disconnect, (account) => {
        onAccount(account);
        toast.success(`${label} disconnected`);
        onDone?.();
      }),
  };
}
