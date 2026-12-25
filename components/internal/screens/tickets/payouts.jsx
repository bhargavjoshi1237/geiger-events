"use client";

import React from "react";
import { Banknote, ExternalLink, Lock } from "lucide-react";
import { Button } from "@geiger/ui/button";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { DataTable, EmptyState, ScreenHeader, StatsBar, StatusPill } from "@/components/internal/shared/screen_kit";
import { moneyTotals } from "@/lib/orders/money";

import { currency, formatDate } from "./constants";
import { StripeOverview } from "./stripe_overview";

const STATUS = {
  paid: { label: "Paid", variant: "success", dotClass: "bg-emerald-400" },
  pending: { label: "Pending", variant: "info", dotClass: "bg-sky-400" },
  in_transit: { label: "On its way", variant: "info", dotClass: "bg-sky-400" },
  failed: { label: "Failed", variant: "danger", dotClass: "bg-red-400" },
  canceled: { label: "Cancelled", variant: "neutral", dotClass: "bg-zinc-400" },
};

const COLUMNS = [
  {
    key: "amount",
    header: "Payout",
    render: (p) => (
      <div className="flex flex-col gap-1">
        <span className="font-medium tabular-nums text-foreground">{currency(p.amount, p.currency)}</span>
        <span className="text-xs text-text-secondary">{p.problem || p.to || "Your bank account"}</span>
      </div>
    ),
  },
  { key: "status", header: "Status", render: (p) => <StatusPill status={p.status} map={STATUS} /> },
  { key: "created", header: "Sent", render: (p) => <span className="text-sm text-text-secondary">{formatDate(p.createdAt)}</span> },
  { key: "arrives", header: "Arrives", render: (p) => <span className="text-sm text-text-secondary">{formatDate(p.arrivesAt)}</span> },
];

function Payouts({ balance, payouts, schedule }) {
  const sum = (rows) => moneyTotals(rows, (r) => r.amount);
  const coming = payouts.filter((p) => p.status === "pending" || p.status === "in_transit");
  return (
    <>
      <StatsBar
        stats={[
          { label: "Ready to pay out", value: sum(balance.available), footer: "In your Stripe balance" },
          { label: "Still clearing", value: sum(balance.pending), footer: "Recent payments Stripe is holding" },
          { label: "On its way", value: sum(coming), footer: `${coming.length} ${coming.length === 1 ? "payout" : "payouts"}` },
        ]}
      />
      {schedule ? <p className="text-sm text-text-secondary">Stripe pays you out: {schedule.charAt(0).toLowerCase() + schedule.slice(1)}.</p> : null}
      <DataTable
        columns={COLUMNS}
        data={payouts}
        getRowKey={(p) => p.id}
        empty={
          <div className="rounded-xl border border-border bg-surface-subtle">
            <EmptyState icon={Banknote} title="No payouts yet" description="Once your first payments clear, Stripe sends them to your bank and they're listed here." />
          </div>
        }
      />
    </>
  );
}

export function PayoutsScreen() {
  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Payouts"
        description="Money on its way from your Stripe account to your bank. It covers everything your organization sells through that account, not only this project."
        actions={
          <Button asChild variant="outline">
            <a href="https://dashboard.stripe.com/payouts" target="_blank" rel="noopener noreferrer">
              Manage in Stripe <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        }
      />
      <StripeOverview view="payouts" notConnected="Connect one to sell tickets. Buyers' payments go straight to it, and Stripe pays them out to your bank.">
        {(data) =>
          data.canManage ? (
            <Payouts {...data} />
          ) : (
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState icon={Lock} title="Only organization owners can see payouts" description="Ask an owner if you need these figures." />
            </div>
          )
        }
      </StripeOverview>
    </MainScreenWrapper>
  );
}

export default PayoutsScreen;
