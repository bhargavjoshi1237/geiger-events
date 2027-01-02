"use client";

import { useCallback, useEffect, useState } from "react";

import { useProject } from "@/context/project-context";
import { getSetting } from "@/lib/supabase/ticketing_settings";

import { REFUND_METHOD_OPTIONS, REFUND_REASON_OPTIONS, defaultOrderSettingsConfig, orderRef } from "./constants";

// Order Settings as the Orders screens use them: the reference prefix, and the refund reasons and methods staff may pick.
export function useOrderSettings() {
  const { projectId } = useProject();
  const [config, setConfig] = useState(defaultOrderSettingsConfig);
  useEffect(() => {
    let alive = true;
    getSetting(projectId, "orders").then((res) => {
      if (alive) setConfig({ ...defaultOrderSettingsConfig(), ...(res?.config || {}) });
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const chosen = (options, values) => {
    const on = options.filter((o) => (values || []).includes(o.value));
    return on.length ? on : options;
  };
  const prefix = config.orderPrefix || "ORD";
  const ref = useCallback((id) => orderRef(id, prefix), [prefix]);
  return {
    ref,
    reasons: chosen(REFUND_REASON_OPTIONS, config.refundReasonCodes),
    methods: chosen(REFUND_METHOD_OPTIONS, config.refundMethods),
  };
}
