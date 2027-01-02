"use client";

import React, { useEffect, useId, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import { Input, Switch, cn } from "@geiger/ui";
import { callJson } from "@/lib/messaging/post_json";
import { listRecords } from "@/lib/supabase/ticketing";
import { currency } from "./builders";

// Who can watch a room or recording: ticket holders, anyone, members, or people who pay for it alone. The shape and the checks live in lib/live/access.js.
import { DEFAULT_ACCESS, normalizeAccess } from "@/lib/live/access";

export { DEFAULT_ACCESS, normalizeAccess };

// `sell` is off for rooms that can't be sold on their own.
export function accessSummary(a, { sell = true } = {}) {
  const v = normalizeAccess(a);
  const ways = [
    v.free ? (v.everyone ? "Anyone" : "Ticket holders") : v.membership.enabled && "Members",
    sell && v.purchase.enabled && v.purchase.price > 0 && "Buy",
    sell && v.rental.enabled && v.rental.price > 0 && "Rent",
  ].filter(Boolean);
  return ways.join(" · ") || "Nobody yet";
}

const PERIOD_SHORT = { monthly: "mo", yearly: "yr", "one-time": "once" };

// --- The field ---------------------------------------------------------------

// `eventId` is the event it belongs to, whose currency the prices are in.
export function AccessControlField({ projectId, eventId = "", sell = true, value, onChange }) {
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
  const selling = sell && (v.purchase.enabled || v.rental.enabled);
  const chosen = v.free ? (v.everyone ? "everyone" : "tickets") : !v.membership.enabled && selling ? "buyers" : "members";
  const options = [
    { key: "tickets", title: "Ticket holders", desc: "People with a ticket or registration for the event, and your members.", pick: () => onChange({ ...v, free: true, everyone: false, sellToOthers: selling }) },
    { key: "everyone", title: "Anyone", desc: "Everybody who can open the event page.", pick: () => onChange({ ...v, free: true, everyone: true, sellToOthers: false }) },
    { key: "members", title: "Members only", desc: "Only people on the plans you choose.", pick: () => setMembership({ enabled: true }) },
    ...(sell ? [{ key: "buyers", title: "People who pay for it", desc: "Nobody gets in free. Ticket holders and members pay too.", pick: () => onChange({ ...v, free: false, everyone: false, sellToOthers: false, membership: { ...v.membership, enabled: false }, purchase: { ...v.purchase, enabled: v.purchase.enabled || !v.rental.enabled } }) }] : []),
  ];
  const setOffer = (key, change) => {
    const next = { ...v, [key]: { ...v[key], ...change } };
    onChange({ ...next, sellToOthers: v.free && (next.purchase.enabled || next.rental.enabled) });
  };

  return (
    <div className="space-y-3">
      <div className={cn("grid gap-2", sell ? "sm:grid-cols-2" : "sm:grid-cols-3")} role="radiogroup" aria-label="Who can watch">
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
      {sell && chosen !== "everyone" ? <Selling projectId={projectId} eventId={eventId} chosen={chosen} purchase={v.purchase} rental={v.rental} onOffer={setOffer} /> : null}
      {sell ? null : <p className="text-xs text-text-secondary">To sell access, sell a ticket for the event and choose Ticket holders.</p>}
    </div>
  );
}

function Price({ id, label, unit, value, step = "any", min = 0, max, onChange }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-xs text-text-secondary">
      {label}
      <Input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={value || ""} onChange={(e) => onChange(Number(e.target.value) || 0)} className="w-28" />
      {unit}
    </label>
  );
}

// Selling it on its own: once, for a number of days, or both.
function Selling({ projectId, eventId, chosen, purchase, rental, onOffer }) {
  const id = useId();
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    callJson(`/api/conference/room-sales?projectId=${projectId}&eventId=${eventId}`, { method: "GET" }).then((res) => alive && setState(res));
    return () => {
      alive = false;
    };
  }, [projectId, eventId]);
  const code = state?.currency ? state.currency.toUpperCase() : "";
  const on = purchase.enabled || rental.enabled;
  const unpriced = (purchase.enabled && !(purchase.price > 0)) || (rental.enabled && !(rental.price > 0));
  const offers = [
    { key: "purchase", title: "One-time purchase", desc: "They pay once and can watch for as long as it's up.", offer: purchase },
    { key: "rental", title: "Rental", desc: "They pay once and can watch for a number of days. It closes by itself.", offer: rental },
  ];
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{chosen === "buyers" ? "How people pay" : "Also sell it to everyone else"}</p>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
        {offers.map(({ key, title, desc, offer }) => (
          <li key={key} className="space-y-3 px-3.5 py-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="text-xs text-text-secondary">{desc}</p>
              </div>
              <Switch aria-label={title} checked={offer.enabled} onCheckedChange={(enabled) => onOffer(key, { enabled })} />
            </div>
            {offer.enabled ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Price id={`${id}-${key}`} label="Price" unit={code} value={offer.price} onChange={(price) => onOffer(key, { price })} />
                {key === "rental" ? <Price id={`${id}-days`} label="For" unit={offer.days === 1 ? "day" : "days"} value={offer.days} step={1} min={1} max={365} onChange={(days) => onOffer(key, { days: Math.min(365, Math.max(1, Math.round(days))) })} /> : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {on ? (
        <div className="space-y-1 text-xs text-text-secondary">
          {unpriced ? <p className="text-foreground">Add a price. Without one it isn&apos;t sold.</p> : null}
          {!eventId ? <p className="text-foreground">Link it to an event first. People buy it on that event&apos;s Watch page.</p> : null}
          {state?.error ? <p>Couldn&apos;t check your payment account. {state.error}</p> : null}
          {state && !state.error && !state.ready ? <p className="text-foreground">Nobody can pay yet. Connect a Stripe account under Tickets, Payments &amp; Methods.</p> : null}
          {state?.otherProvider ? <p>These payments only go through Stripe. Square and PayPal can&apos;t take them yet.</p> : null}
          {state?.demo ? <p>Demo mode is on, so payments are only pretend.</p> : null}
          <p>The money goes to your own account. The event&apos;s tax for tickets applies.{rental.enabled ? " Rental days count from the payment, or from the start if that is later." : ""}</p>
        </div>
      ) : null}
    </div>
  );
}

export default AccessControlField;
