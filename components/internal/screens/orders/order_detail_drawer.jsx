"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  CreditCard,
  ExternalLink,
  Loader2,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  StickyNote,
} from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@geiger/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { Field, SettingRow, SettingsList, StatusPill, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";

import { formatMoney } from "@geiger/pay";
import { paidWith } from "@/lib/orders/paid_with";
import { listOrderEvents, addOrderEvent, resendReceipt } from "@/lib/supabase/order_events";
import { listOrderAssignments } from "@/lib/supabase/seating";
import { listRefundsForOrder, issueRefund } from "@/lib/supabase/order_refunds";
import { cancelOrder } from "@/lib/supabase/orders";
import { LogoLoading } from "@geiger/ui";
import {
  ORDER_STATUS_MAP,
  ORDER_EVENT_LABELS,
  REFUND_REASON_OPTIONS,
  REFUND_METHOD_OPTIONS,
  currency,
  formatDateTime,
  orderRef,
  reasonLabel,
  methodLabel,
  refundDone,
} from "./constants";

export function RefundDialog({ open, onOpenChange, order, onConfirm, pending, askedAmount = 0 }) {
  const remaining = Math.max(0, (order?.total || 0) - (order?.refundedTotal || 0));
  const { online: paidOnline, label: paidTo } = paidWith(order);
  const [amount, setAmount] = useState(Math.min(askedAmount || remaining, remaining));
  const [reasonCode, setReasonCode] = useState("requested_by_customer");
  const [method, setMethod] = useState(paidOnline ? "original" : "manual");
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);

  const toCard = method === "original";
  const value = Number(amount) || 0;
  const amountInvalid = value <= 0 || value > remaining;

  const submit = () => {
    if (value <= 0) {
      flagField("Amount", "Enter a refund amount above zero.");
      return;
    }
    if (value > remaining) {
      toast.error(`You can refund at most ${currency(remaining)} on this order.`);
      return;
    }
    onConfirm({ amount: value, reasonCode, method, reason, restock });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>Refund order</DialogTitle>
          <DialogDescription>
            {order ? `${order.name || "This buyer"} · ${orderRef(order.id)}. ` : ""}
            {currency(remaining)} refundable.{" "}
            {toCard
              ? `The money goes from your ${paidTo} balance back the way the buyer paid. This can't be undone.`
              : "This updates your records only, so return the money yourself."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount">
              <Input
                type="number"
                min={0}
                max={remaining}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular-nums"
              />
            </Field>
            <Field label="Method">
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REFUND_METHOD_OPTIONS.filter((m) => paidOnline || m.value !== "original").map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="Reason">
            <Select value={reasonCode} onValueChange={setReasonCode}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REFUND_REASON_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Note" hint="Optional: shown on the order timeline.">
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Buyer can no longer attend."
            />
          </Field>
          {/* A part refund leaves the buyer with their tickets. */}
          {remaining > 0 && value >= remaining ? (
            <SettingsList>
              <SettingRow
                title="Put tickets back on sale"
                description="People on the waitlist get them first. Turn this off to keep the places empty."
                checked={restock}
                onCheckedChange={setRestock}
              />
            </SettingsList>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={pending || amountInvalid}
            onClick={submit}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {toCard ? `Refund ${currency(value)}` : `Record ${currency(value)} Refund`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineRow({ label, value, muted, strong }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className={muted ? "text-text-secondary" : "text-foreground"}>{label}</span>
      <span
        className={
          strong
            ? "font-semibold tabular-nums text-foreground dark:text-white"
            : "tabular-nums text-foreground"
        }
      >
        {value}
      </span>
    </div>
  );
}

function stripeMoney(amount, currencyCode) {
  if (typeof amount !== "number") return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: String(currencyCode || "usd").toUpperCase(),
    }).format(amount / 100);
  } catch {
    return `${String(currencyCode || "usd").toUpperCase()} ${(amount / 100).toFixed(2)}`;
  }
}

function StripeDetail({ label, value, mono = false }) {
  if (value == null || value === "") return null;
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wider text-text-tertiary">
        {label}
      </p>
      <p
        className={`mt-0.5 break-words text-xs text-foreground ${mono ? "font-mono" : ""}`}
      >
        {String(value)}
      </p>
    </div>
  );
}

// What Square or PayPal told us about a payment. PayPal has no card to describe.
function GatewayPayment({ label, payment }) {
  return (
    <div className="rounded-xl border border-border bg-surface-subtle p-4">
      <div className="mb-4 flex items-center gap-2">
        <CreditCard className="h-4 w-4 text-text-secondary" />
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">{label} payment</p>
          {payment.capturedAt ? <p className="text-xs text-text-tertiary">Captured {formatDateTime(payment.capturedAt)}</p> : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <StripeDetail label="Amount received" value={payment.amount == null ? null : formatMoney(payment.amount, payment.currency)} />
        <StripeDetail label="Payment method" value={payment.method} />
        {payment.card ? (
          <>
            <StripeDetail label="Card" value={[payment.card, payment.funding].filter(Boolean).join(" · ")} />
            <StripeDetail label="CVC check" value={payment.cvc} />
            <StripeDetail label="Postal check" value={payment.postalCode} />
          </>
        ) : null}
        <div className="col-span-2">
          <StripeDetail label={`${label} reference`} value={payment.reference} mono />
        </div>
      </div>
    </div>
  );
}

function addressText(address) {
  if (!address || typeof address !== "object") return null;
  return [
    address.line1,
    address.line2,
    address.city,
    address.state,
    address.postal_code,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

function OrderDrawerBody({ order, eventName, onRefunded, onCancelled }) {
  const [events, setEvents] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [refundOpen, setRefundOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [seats, setSeats] = useState([]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listOrderEvents(order.id),
      listRefundsForOrder(order.id),
      listOrderAssignments(order.id),
    ]).then(([ev, rf, assignments]) => {
      if (!alive) return;
      setEvents(ev ?? []);
      setRefunds(rf ?? []);
      setSeats(assignments ?? []);
      setLoadFailed(!ev || !rf);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [order.id, attempt, setLoadFailed]);

  const remaining = Math.max(0, (order.total || 0) - (order.refundedTotal || 0));
  const canRefund = !order.cancelledAt && remaining > 0;
  const canCancel = !order.cancelledAt;

  const lineItems = useMemo(() => {
    const rows =
      order.lines.length > 1
        ? order.lines.map((line) => ({ label: `${line.name} × ${line.qty}`, value: currency(line.unit * line.qty) }))
        : [
            {
              label: `${order.ticket || "Ticket"} × ${order.quantity || 1}`,
              value: currency((order.price || 0) * (order.quantity || 1)),
            },
          ];
    if (seats.length) {
      rows.push({
        label: `Seats: ${seats.map((a) => a.label || a.seatLabel).filter(Boolean).join(", ")}`,
        value: "assigned",
        muted: true,
      });
    }
    if (order.donation) {
      rows.push({ label: "Donation", value: currency(Number(order.donation) || 0) });
    }
    if (order.discount) {
      const d = order.discount;
      const label =
        typeof d === "object" ? `Discount${d.code ? ` (${d.code})` : ""}` : "Discount";
      rows.push({ label, value: "applied", muted: true });
    }
    return rows;
  }, [order, seats]);

  const paid = paidWith(order);
  const stripeDetails = useMemo(() => {
    const snapshot = order.stripePaymentDetails;
    const session = snapshot?.checkoutSession;
    if (!session || typeof session !== "object") return null;
    const intent =
      session.payment_intent && typeof session.payment_intent === "object"
        ? session.payment_intent
        : null;
    const charge =
      intent?.latest_charge && typeof intent.latest_charge === "object"
        ? intent.latest_charge
        : null;
    const paymentMethod =
      intent?.payment_method && typeof intent.payment_method === "object"
        ? intent.payment_method
        : null;
    const balanceTransaction =
      charge?.balance_transaction && typeof charge.balance_transaction === "object"
        ? charge.balance_transaction
        : null;
    const methodDetails = charge?.payment_method_details || {};
    const card = paymentMethod?.card || methodDetails.card || null;
    const billing = paymentMethod?.billing_details || charge?.billing_details || {};
    return {
      snapshot,
      session,
      intent,
      charge,
      paymentMethod,
      balanceTransaction,
      methodDetails,
      card,
      billing,
    };
  }, [order.stripePaymentDetails]);

  const handleRefund = async ({ amount, reasonCode, method, reason, restock }) => {
    if (!order) return;
    setPending(true);
    const res = await issueRefund({
      orderId: order.id,
      amount,
      reasonCode,
      method,
      reason,
      restock,
    });
    setPending(false);
    if (!res.ok) {
      toast.error(res.error || "Couldn't refund this order.");
      return;
    }
    setRefundOpen(false);
    toast.success(refundDone(amount, res));
    const [ev, rf] = await Promise.all([
      listOrderEvents(order.id),
      listRefundsForOrder(order.id),
    ]);
    setEvents(ev ?? []);
    setRefunds(rf ?? []);
    onRefunded?.(order.id, { refundedTotal: res.refundedTotal });
  };

  const handleCancel = async () => {
    if (!order) return;
    const ok = await cancelOrder(order.id);
    if (!ok) {
      toast.error("Couldn't cancel the order.");
      return;
    }
    toast.success("Order cancelled.");
    onCancelled?.(order.id);
    const ev = await listOrderEvents(order.id);
    setEvents(ev ?? []);
  };

  const handleReceipt = async () => {
    if (!order) return;
    const res = await resendReceipt(order);
    if (!res.ok) {
      toast.error(res.error || "Couldn't send the receipt.");
      return;
    }
    if (res.event) setEvents((prev) => [res.event, ...prev]);
    toast.success(`Receipt sent to ${order.email}.`);
  };

  const handleNote = async () => {
    const text = note.trim();
    if (!order || !text) return;
    setNote("");
    const saved = await addOrderEvent({
      orderId: order.id,
      projectId: order.projectId,
      type: "note",
      summary: text,
    });
    if (!saved) {
      toast.error("Couldn't add the note.");
      return;
    }
    setEvents((prev) => [saved, ...prev]);
  };

  return (
    <>
      <SheetHeader className="border-b border-border p-5">
        <div className="flex items-center gap-2">
          <SheetTitle className="text-base">{orderRef(order.id)}</SheetTitle>
          <StatusPill status={order.displayStatus} map={ORDER_STATUS_MAP} />
        </div>
        <SheetDescription>
          {order.name || "Unnamed buyer"} · {eventName || "—"}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-6 p-5">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                    Buyer
                  </p>
                  <p className="mt-1 truncate text-foreground">{order.name || "—"}</p>
                  <p className="truncate text-xs text-text-secondary">
                    {order.email || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                    Placed
                  </p>
                  <p className="mt-1 text-foreground">{formatDateTime(order.createdAt)}</p>
                  <p className="text-xs text-text-secondary">
                    {paid.online ? [paid.gateway?.method || "Card", paid.label].join(" · ") : "No payment ref"}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-subtle p-4">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                  Items
                </p>
                <div className="divide-y divide-border">
                  {lineItems.map((li, i) => (
                    <LineRow key={i} {...li} />
                  ))}
                </div>
                <div className="mt-1 border-t border-border-strong pt-1">
                  <LineRow label="Total" value={currency(order.total)} strong />
                  {order.refundedTotal > 0 ? (
                    <>
                      <LineRow
                        label="Refunded"
                        value={`-${currency(order.refundedTotal)}`}
                        muted
                      />
                      <LineRow label="Net" value={currency(remaining)} strong />
                    </>
                  ) : null}
                </div>
              </div>

              {stripeDetails ? (
                <div className="rounded-xl border border-border bg-surface-subtle p-4">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-text-secondary" />
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                          Stripe payment
                        </p>
                        <p className="text-xs text-text-tertiary">
                          Captured {formatDateTime(stripeDetails.snapshot.capturedAt)}
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] font-medium capitalize text-emerald-700 dark:text-emerald-300">
                      {stripeDetails.intent?.status || stripeDetails.session.payment_status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <StripeDetail
                      label="Amount received"
                      value={stripeMoney(
                        stripeDetails.intent?.amount_received ?? stripeDetails.session.amount_total,
                        stripeDetails.intent?.currency || stripeDetails.session.currency,
                      )}
                    />
                    <StripeDetail
                      label="Payment method"
                      value={
                        stripeDetails.card
                          ? `${stripeDetails.card.brand || "Card"} •••• ${stripeDetails.card.last4 || "—"}`
                          : stripeDetails.paymentMethod?.type ||
                            stripeDetails.methodDetails?.type ||
                            "Stripe"
                      }
                    />
                    <StripeDetail
                      label="Processing fee"
                      value={stripeMoney(
                        stripeDetails.balanceTransaction?.fee,
                        stripeDetails.balanceTransaction?.currency,
                      )}
                    />
                    <StripeDetail
                      label="Net"
                      value={stripeMoney(
                        stripeDetails.balanceTransaction?.net,
                        stripeDetails.balanceTransaction?.currency,
                      )}
                    />
                    <StripeDetail
                      label="Paid at"
                      value={
                        stripeDetails.charge?.created
                          ? formatDateTime(
                              new Date(stripeDetails.charge.created * 1000).toISOString(),
                            )
                          : null
                      }
                    />
                    <StripeDetail
                      label="Card"
                      value={
                        stripeDetails.card
                          ? [
                              stripeDetails.card.funding,
                              stripeDetails.card.country,
                              stripeDetails.card.exp_month && stripeDetails.card.exp_year
                                ? `exp ${stripeDetails.card.exp_month}/${stripeDetails.card.exp_year}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : null
                      }
                    />
                    <StripeDetail label="Billing name" value={stripeDetails.billing?.name} />
                    <StripeDetail label="Billing email" value={stripeDetails.billing?.email} />
                    <div className="col-span-2">
                      <StripeDetail
                        label="Billing address"
                        value={addressText(stripeDetails.billing?.address)}
                      />
                    </div>
                    <StripeDetail
                      label="CVC check"
                      value={stripeDetails.card?.checks?.cvc_check}
                    />
                    <StripeDetail
                      label="Postal check"
                      value={stripeDetails.card?.checks?.address_postal_code_check}
                    />
                    <StripeDetail
                      label="Risk"
                      value={
                        stripeDetails.charge?.outcome?.risk_level
                          ? `${stripeDetails.charge.outcome.risk_level}${
                              stripeDetails.charge.outcome.risk_score != null
                                ? ` (${stripeDetails.charge.outcome.risk_score})`
                                : ""
                            }`
                          : null
                      }
                    />
                    <StripeDetail
                      label="Seller message"
                      value={stripeDetails.charge?.outcome?.seller_message}
                    />
                  </div>

                  {stripeDetails.charge?.receipt_url ? (
                    <a
                      href={stripeDetails.charge.receipt_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-4 flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-300 hover:text-sky-800 dark:hover:text-sky-200"
                    >
                      <Receipt className="h-3.5 w-3.5" /> View Stripe receipt
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}

                  <div className="mt-4 border-t border-border pt-4">
                    <div className="mb-3 flex items-center gap-2 text-xs text-text-secondary">
                      <ShieldCheck className="h-3.5 w-3.5" /> Stripe references
                    </div>
                    <div className="grid gap-3">
                      <StripeDetail label="Checkout Session" value={stripeDetails.session.id} mono />
                      <StripeDetail label="PaymentIntent" value={stripeDetails.intent?.id} mono />
                      <StripeDetail label="Charge" value={stripeDetails.charge?.id} mono />
                      <StripeDetail
                        label="PaymentMethod"
                        value={stripeDetails.paymentMethod?.id}
                        mono
                      />
                      <StripeDetail
                        label="Balance transaction"
                        value={stripeDetails.balanceTransaction?.id}
                        mono
                      />
                    </div>
                  </div>

                  <details className="mt-4 border-t border-border pt-4">
                    <summary className="cursor-pointer text-xs font-medium text-text-secondary hover:text-foreground">
                      Full stored Stripe response
                    </summary>
                    <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-background p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                      {JSON.stringify(stripeDetails.snapshot, null, 2)}
                    </pre>
                  </details>
                </div>
              ) : paid.gateway ? (
                <GatewayPayment label={paid.label} payment={paid.gateway} />
              ) : order.stripePaymentIntentId ? (
                <div className="rounded-xl border border-dashed border-border p-4 text-xs text-text-secondary">
                  This legacy order has Stripe references but no stored payment snapshot.
                  New payments will include full details.
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                  disabled={!canRefund}
                  onClick={() => setRefundOpen(true)}
                >
                  <RotateCcw className="h-4 w-4" /> Refund
                </Button>
                <Button
                  variant="outline"
                  className="border-border bg-surface-card text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  onClick={handleReceipt}
                >
                  <Receipt className="h-4 w-4" /> Resend Receipt
                </Button>
                <Button
                  variant="outline"
                  className="border-border bg-surface-card text-red-700 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
                  disabled={!canCancel}
                  onClick={() => setCancelConfirmOpen(true)}
                >
                  <Ban className="h-4 w-4" /> Cancel
                </Button>
              </div>

              {refunds.length ? (
                <div>
                  <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                    Refunds
                  </p>
                  <div className="space-y-2">
                    {refunds.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-sm"
                      >
                        <span className="text-foreground">
                          {reasonLabel(r.reasonCode)} · {methodLabel(r.method)}
                        </span>
                        <span className="font-semibold tabular-nums text-red-700 dark:text-red-300">
                          -{currency(r.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add an internal note…"
                  onKeyDown={(e) => e.key === "Enter" && handleNote()}
                />
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0 border-border bg-surface-card text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  aria-label="Add note"
                  onClick={handleNote}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>

              <div>
                <p className="mb-3 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                  Timeline
                </p>
                {loadFailed ? (
                  <LoadError what="the timeline" onRetry={retryLoad} />
                ) : loading ? (
                  <div className="flex items-center py-4">
                    <LogoLoading size={40} />
                  </div>
                ) : events.length ? (
                  <ol className="space-y-3">
                    {events.map((e) => (
                      <li key={e.id} className="flex gap-3">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-border-strong" />
                        <div className="min-w-0">
                          <p className="text-sm text-foreground">
                            {ORDER_EVENT_LABELS[e.type] || e.type}
                            {e.amount != null ? ` · ${currency(e.amount)}` : ""}
                          </p>
                          {e.summary &&
                          e.summary !== (ORDER_EVENT_LABELS[e.type] || "") ? (
                            <p className="truncate text-xs text-text-secondary">
                              {e.summary}
                            </p>
                          ) : null}
                          <p className="text-xs text-text-tertiary">
                            {formatDateTime(e.createdAt)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="flex items-center gap-2 py-2 text-sm text-text-secondary">
                    <StickyNote className="h-4 w-4" /> No activity yet.
                  </p>
                )}
              </div>
            </div>

      <RefundDialog
        key={refundOpen ? "open" : "closed"}
        open={refundOpen}
        onOpenChange={setRefundOpen}
        order={order}
        onConfirm={handleRefund}
        pending={pending}
      />

      <Dialog
        open={cancelConfirmOpen}
        onOpenChange={setCancelConfirmOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Order</DialogTitle>
            <DialogDescription>
              Cancel{" "}
              <span className="font-medium text-foreground">
                {orderRef(order.id)}
              </span>{" "}
              from{" "}
              <span className="font-medium text-foreground">
                {order.name || "this buyer"}
              </span>
              ? The buyer loses their tickets, which go back on sale, and no money is returned. To return it, refund the order first. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                setCancelConfirmOpen(false);
                handleCancel();
              }}
            >
              <Ban className="h-4 w-4" /> Cancel Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OrderDetailDrawer({
  order,
  eventName,
  onOpenChange,
  onRefunded,
  onCancelled,
}) {
  return (
    <Sheet open={!!order} onOpenChange={(o) => !o && onOpenChange?.(false)}>
      <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-md">
        {order ? (
          <OrderDrawerBody
            key={order.id}
            order={order}
            eventName={eventName}
            onRefunded={onRefunded}
            onCancelled={onCancelled}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export default OrderDetailDrawer;
