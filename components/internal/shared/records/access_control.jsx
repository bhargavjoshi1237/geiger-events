"use client";

import React, { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import { cn } from "@geiger/ui";
import { listRecords } from "@/lib/supabase/ticketing";
import { currency } from "./builders";

// Who can watch a room or recording: ticket holders, anyone, or members. The shape and the checks live in lib/live/access.js.
import { DEFAULT_ACCESS, normalizeAccess } from "@/lib/live/access";

export { DEFAULT_ACCESS, normalizeAccess };

export function accessSummary(a) {
  const v = normalizeAccess(a);
  if (v.free) return v.everyone ? "Anyone" : "Ticket holders";
  return v.membership.enabled ? "Members" : "Nobody yet";
}

const PERIOD_SHORT = { monthly: "mo", yearly: "yr", "one-time": "once" };

// --- The field ---------------------------------------------------------------

export function AccessControlField({ projectId, value, onChange }) {
  const v = normalizeAccess(value);
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    listRecords(projectId, "membership").then((rows) => {
      if (!alive) return;
      setPlans((rows ?? []).filter((r) => r.active !== false));
      setLoadingPlans(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const setMembership = (partial) => onChange({ ...v, free: false, everyone: false, membership: { ...v.membership, ...partial } });
  const togglePlan = (id) =>
    setMembership({ enabled: true, planIds: v.membership.planIds.includes(id) ? v.membership.planIds.filter((p) => p !== id) : [...v.membership.planIds, id] });
  const chosen = !v.free ? "members" : v.everyone ? "everyone" : "tickets";
  const options = [
    { key: "tickets", title: "Ticket holders", desc: "People with a ticket or registration for the event, and your members.", pick: () => onChange({ ...v, free: true, everyone: false }) },
    { key: "everyone", title: "Anyone", desc: "Everybody who can open the event page.", pick: () => onChange({ ...v, free: true, everyone: true }) },
    { key: "members", title: "Members only", desc: "Only people on the plans you choose.", pick: () => setMembership({ enabled: true }) },
  ];
  const soldAlone = !v.free && (v.purchase.enabled || v.rental.enabled);

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Who can watch">
        {options.map((opt) => (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={chosen === opt.key}
            onClick={opt.pick}
            className={cn("rounded-xl border px-3.5 py-3 text-left transition-colors", chosen === opt.key ? "border-primary/50 bg-primary/10" : "border-border bg-surface-subtle/40 hover:bg-surface-hover")}
          >
            <p className="text-sm font-medium text-foreground">{opt.title}</p>
            <p className="mt-0.5 text-xs text-text-secondary">{opt.desc}</p>
          </button>
        ))}
      </div>

      {chosen === "members" ? (
        loadingPlans ? (
          <div className="flex items-center gap-2 text-xs text-text-secondary"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading plans…</div>
        ) : plans.length ? (
          <div className="space-y-1.5">
            {plans.map((p) => {
              const on = v.membership.enabled && v.membership.planIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => togglePlan(p.id)}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors", on ? "border-primary/50 bg-primary/10" : "border-border bg-surface-subtle hover:bg-surface-hover")}
                >
                  <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong")}>{on ? <Check className="h-3 w-3" /> : null}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{p.name}</span>
                  <span className="shrink-0 text-xs text-text-secondary">{currency(p.config?.price)}{p.config?.billingPeriod ? `/${PERIOD_SHORT[p.config.billingPeriod] || p.config.billingPeriod}` : ""}</span>
                </button>
              );
            })}
            {v.membership.planIds.length ? null : <p className="text-xs text-text-secondary">Choose at least one plan. Plans that include recordings in their benefits already count.</p>}
          </div>
        ) : (
          <p className="text-xs text-text-secondary">No membership plans yet. Create one under Memberships first.</p>
        )
      ) : null}
      <p className="text-xs text-text-secondary">
        {soldAlone ? "This was set to be sold or rented on its own, which isn't available. " : ""}To sell access, sell a ticket for the event and choose Ticket holders.
      </p>
    </div>
  );
}

export default AccessControlField;
