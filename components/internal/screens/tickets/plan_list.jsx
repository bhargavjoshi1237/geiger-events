"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import { LogoLoading } from "@geiger/ui";

import { EmptyState, LoadError, SectionCard, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { listProjectInstallments } from "@/lib/supabase/order_installments";
import { listProjectOrders } from "@/lib/supabase/orders";

import { useOrderSettings } from "../orders/use_order_settings";
import { currency, formatDate } from "./constants";

const STATUS = {
  running: { label: "On track", variant: "info", dotClass: "bg-sky-400" },
  retrying: { label: "Card refused, trying again", variant: "warning", dotClass: "bg-amber-400" },
  failed: { label: "Card refused", variant: "danger", dotClass: "bg-red-400" },
  done: { label: "Paid in full", variant: "success", dotClass: "bg-emerald-400" },
  stopped: { label: "Stopped", variant: "neutral", dotClass: "bg-zinc-400" },
};

function planOf(orderId, payments, order) {
  const has = (status) => payments.some((p) => p.status === status);
  const next = payments.find((p) => p.status === "scheduled");
  const paid = payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0);
  let status = "running";
  if (has("failed")) status = "failed";
  else if (has("cancelled")) status = "stopped";
  else if (!next && !has("charging")) status = "done";
  else if (next?.attempts > 0) status = "retrying";
  return { id: orderId, name: order?.name || order?.email || "Unknown buyer", currency: payments[0].currency, total: payments.reduce((sum, p) => sum + p.amount, 0), paid, next, status };
}

// Orders being paid in parts, the ones that need attention first.
export function PlanList() {
  const { projectId } = useProject();
  const { ref } = useOrderSettings();
  const [data, setData] = useState({ payments: [], orders: [] });
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    Promise.all([listProjectInstallments(projectId), listProjectOrders(projectId)]).then(([payments, orders]) => {
      if (!alive) return;
      setData({ payments: payments ?? [], orders: orders ?? [] });
      setLoadFailed(Boolean(projectId) && (!payments || !orders));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const plans = useMemo(() => {
    const orders = new Map(data.orders.map((o) => [o.id, o]));
    const byOrder = new Map();
    for (const p of data.payments) byOrder.set(p.orderId, [...(byOrder.get(p.orderId) || []), p]);
    const rank = Object.keys(STATUS);
    const urgent = (s) => (s === "failed" ? -2 : s === "retrying" ? -1 : rank.indexOf(s));
    return [...byOrder].map(([id, payments]) => planOf(id, payments, orders.get(id))).sort((a, b) => urgent(a.status) - urgent(b.status));
  }, [data]);

  if (loadFailed) return <LoadError what="your payment plans" onRetry={retryLoad} />;
  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <LogoLoading size={40} label="Loading payment plans" />
      </div>
    );
  }
  if (!plans.length) return <EmptyState icon={CalendarClock} title="No payment plans yet" description="When a buyer chooses to pay in parts, their order is listed here." />;

  return (
    <SectionCard bare>
      <div className="divide-y divide-border">
        {plans.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-foreground">{p.name}</span>
                <StatusPill status={p.status} map={STATUS} />
              </div>
              <p className="mt-0.5 truncate text-xs text-text-secondary">
                {ref(p.id)}
                {p.next ? ` · next ${currency(p.next.amount + p.next.lateFee, p.currency)} on ${formatDate(p.next.nextAttemptAt || p.next.dueAt)}` : ""}
              </p>
            </div>
            <span className="shrink-0 text-right text-sm tabular-nums text-foreground">
              {currency(p.paid, p.currency)}
              <span className="block text-xs text-text-secondary">of {currency(p.total, p.currency)}</span>
            </span>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
