"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  CreditCard,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  ShieldCheck,
  StickyNote,
  Ticket,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { Field, SettingRow, SettingsList, StatusPill, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";

import { formatMoney, fromMinorUnits } from "@geiger/pay";
import { refundTax } from "@/lib/orders/money";
import { paidWith } from "@/lib/orders/paid_with";
import { listOrderEvents, addOrderEvent, openInvoice, reissueTicket, resendTickets, sendReceipt } from "@/lib/supabase/order_events";
import { listOrderInstallments } from "@/lib/supabase/order_installments";
import { listOrderAssignments } from "@/lib/supabase/seating";
import { listRefundsForOrder, issueRefund } from "@/lib/supabase/order_refunds";
import { cancelOrder } from "@/lib/supabase/orders";
import { LogoLoading } from "@geiger/ui";
import {
  ORDER_STATUS_MAP,
  ORDER_EVENT_LABELS,
  currency,
  formatDate,
  formatDateTime,
  reasonLabel,
  methodLabel,
  refundDone,
} from "./constants";
import { OrderExtras } from "./order_extras";
import { useOrderSettings } from "./use_order_settings";

const PLAN_STATUS = { paid: "Paid", charging: "Being taken", failed: "Card refused", cancelled: "Stopped" };

// Money taken at the door outside Stripe is only written down, so the order says how it was paid.
const DOOR_PAID = { cash: "Cash", card: "Other card terminal", comp: "Free of charge", free: "Free ticket" };

// Who took the money. The later events of a season ticket share the first one's payment, so they have its reference but no session.
function paymentOf(order) {
  const payment = paidWith(order);
  if (payment.online || !order?.stripePaymentIntentId) return payment;
  return { ...payment, label: "Stripe", online: Boolean(order.season) };
}

function paidHow(order, payment) {
  if (payment.label) return [payment.gateway?.method || "Card", payment.label].join(" · ");
  const door = DOOR_PAID[order.door?.method];
  return door ? `${door} · ${order.door.kiosk ? "Kiosk" : "Door"}` : "No payment ref";
}

// `paid` is what has reached you so far, when that's less than the order's total (a payment plan).
export function RefundDialog({ open, onOpenChange, order, onConfirm, pending, askedAmount = 0, paid = null }) {
  const { ref, reasons, methods } = useOrderSettings();
  const remaining = Math.max(0, Math.round(((paid ?? order?.total ?? 0) - (order?.refundedTotal || 0)) * 1000) / 1000);
  const money = (n) => currency(n, order?.currency);
  const { online: paidOnline, label: paidTo } = paymentOf(order);
  const [amount, setAmount] = useState(Math.min(askedAmount || remaining, remaining));
  const [pickedReason, setReasonCode] = useState("requested_by_customer");
  const [pickedMethod, setMethod] = useState(paidOnline ? "original" : "manual");
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);

  // Order Settings may leave out the usual choice, so the first one allowed stands in for it.
  const pickFrom = (options, value) => (options.some((o) => o.value === value) ? value : options[0]?.value);
  const usable = methods.filter((m) => paidOnline || m.value !== "original");
  const methodOptions = usable.length ? usable : [{ value: "manual", label: methodLabel("manual") }];
  const reasonCode = pickFrom(reasons, pickedReason);
  const method = pickFrom(methodOptions, pickedMethod);
  const toCard = method === "original";
  const value = Number(amount) || 0;
  const tax = order?.tax && value > 0 && value <= remaining ? refundTax(order, value) : 0;
  const amountInvalid = value <= 0 || value > remaining;

  const submit = () => {
    if (value <= 0) {
      flagField("Amount", "Enter a refund amount above zero.");
      return;
    }
    if (value > remaining) {
      toast.error(`You can refund at most ${money(remaining)} on this order.`);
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
            {order ? `${order.name || "This buyer"} · ${ref(order.id)}. ` : ""}
            {money(remaining)} refundable.{" "}
            {toCard
              ? `The money goes from your ${paidTo} balance back the way the buyer paid. This can't be undone.`
              : "This updates your records only, so return the money yourself."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount" hint={tax > 0 ? `Includes ${money(tax)} of tax.` : undefined}>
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
                  {methodOptions.map((m) => (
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
                {reasons.map((r) => (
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
            {toCard ? `Refund ${money(value)}` : `Record ${money(value)} Refund`}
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

const stripeMoney = (amount, code) => (typeof amount === "number" ? currency(fromMinorUnits(amount, code || "usd"), code) : "—");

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

function OrderDrawerBody({ order, eventName, onRefunded, onCancelled, onReissued }) {
  const [events, setEvents] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [refundOpen, setRefundOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [reissueOpen, setReissueOpen] = useState(false);
  const [reissuing, setReissuing] = useState(false);
  const [seats, setSeats] = useState([]);
  const [plan, setPlan] = useState([]);
  const [sending, setSending] = useState("");
  const { ref } = useOrderSettings();
  const money = (n) => currency(n, order.currency);
  const onPlan = Boolean(order.plan);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listOrderEvents(order.id),
      listRefundsForOrder(order.id),
      listOrderAssignments(order.id),
      onPlan ? listOrderInstallments(order.id) : Promise.resolve([]),
    ]).then(([ev, rf, assignments, payments]) => {
      if (!alive) return;
      setEvents(ev ?? []);
      setRefunds(rf ?? []);
      setSeats(assignments ?? []);
      setPlan(payments ?? []);
      setLoadFailed(!ev || !rf || !payments);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [order.id, onPlan, attempt, setLoadFailed]);

  // On a payment plan only what has been taken so far can go back.
  const paid = plan.length ? plan.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0) : null;
  const remaining = Math.max(0, (paid ?? order.total ?? 0) - (order.refundedTotal || 0));
  const canRefund = !order.cancelledAt && remaining > 0;
  const canCancel = !order.cancelledAt;

  const lineItems = useMemo(() => {
    const rows = order.breakdown.items.map((item) => ({
      label: item.qty ? `${item.label} × ${item.qty}` : item.label,
      value: currency(item.amount, order.currency),
    }));
    const places = seats.map((a) => a.label || a.seatLabel).filter(Boolean).join(", ");
    if (places) rows.push({ label: `Seats: ${places}`, value: "", muted: true });
    for (const a of seats) if (a.seatNote) rows.push({ label: [a.label || a.seatLabel, a.seatNote].filter(Boolean).join(" · "), value: "", muted: true });
    const code = order.discount?.code;
    // Older orders didn't keep what a code took off.
    if (code && !rows.some((r) => r.label.includes(code))) rows.push({ label: `Discount code ${code}`, value: "Included", muted: true });
    return rows;
  }, [order, seats]);
  const { tax } = order.breakdown;
  const taxRows = (tax?.lines || []).map((line) => ({ label: `${tax.inclusive ? "Includes " : ""}${line.name} ${line.percent}%`, value: money(line.amount), muted: true }));

  const payment = paymentOf(order);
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
    toast.success(refundDone(amount, res, order.currency));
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

  const handleSend = async (kind) => {
    setSending(kind);
    const res = kind === "tickets" ? await resendTickets(order.id) : await sendReceipt(order, kind);
    setSending("");
    if (!res.ok) {
      toast.error(res.error || "Couldn't send the email. Try again.");
      return;
    }
    if (res.event) setEvents((prev) => [res.event, ...prev]);
    toast.success(`${{ tickets: "Tickets", receipt: "Receipt", invoice: "Invoice" }[kind]} sent to ${res.to}.`);
  };

  // The order comes back under a new id, so the screen behind has to swap it.
  const handleReissue = async () => {
    setReissuing(true);
    const res = await reissueTicket(order.id);
    setReissuing(false);
    if (!res.ok) {
      toast.error(res.error || "Couldn't replace the code. Try again.");
      return;
    }
    setReissueOpen(false);
    if (res.emailed) toast.success(`The old code no longer works. The new ticket is on its way to ${res.to}.`);
    else toast.warning("The old code no longer works, but the new ticket wasn't emailed. Use Send, then Email Tickets.");
    onReissued(order.id, res.orderId);
  };

  // The tab opens first, as browsers block one opened after a wait.
  const handleInvoice = async () => {
    const tab = window.open("", "_blank");
    const res = await openInvoice(order.id);
    if (res.ok && tab) {
      tab.opener = null;
      tab.location = res.invoiceUrl;
      return;
    }
    tab?.close();
    toast.error(res.ok ? "Your browser blocked the new tab. Allow pop-ups and try again." : res.error || "Couldn't open the invoice.");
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
          <SheetTitle className="text-base">{ref(order.id)}</SheetTitle>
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
                    {paidHow(order, payment)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-subtle p-4">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                  Items
                </p>
                {order.season ? (
                  <p className="mb-1 text-xs text-text-secondary">
                    Part of the season ticket {order.season.name}, one payment for {order.season.events} events.
                  </p>
                ) : null}
                <div className="divide-y divide-border">
                  {lineItems.map((li, i) => (
                    <LineRow key={i} {...li} />
                  ))}
                </div>
                <div className="mt-1 border-t border-border-strong pt-1">
                  {tax && !tax.inclusive ? taxRows.map((row) => <LineRow key={row.label} {...row} />) : null}
                  <LineRow label="Total" value={money(order.total)} strong />
                  {tax?.inclusive ? taxRows.map((row) => <LineRow key={row.label} {...row} />) : null}
                  {order.charge ? <LineRow label="Charged to the card" value={currency(order.charge.amount, order.charge.currency)} muted /> : null}
                  {order.refundedTotal > 0 ? (
                    <>
                      <LineRow
                        label="Refunded"
                        value={`-${money(order.refundedTotal)}`}
                        muted
                      />
                      <LineRow label="Net" value={money(order.total - order.refundedTotal)} strong />
                    </>
                  ) : null}
                </div>
              </div>

              <OrderExtras order={order} />

              {plan.length ? (
                <div className="rounded-xl border border-border bg-surface-subtle p-4">
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                    Payment plan
                  </p>
                  <div className="divide-y divide-border">
                    {plan.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <div className="min-w-0">
                          <p className="text-foreground">{p.seq === 0 ? "Deposit" : `Payment ${p.seq}`}</p>
                          <p className="text-xs text-text-secondary">
                            {p.status === "paid" ? `Paid ${formatDate(p.paidAt)}` : p.status === "scheduled" ? `${p.attempts ? "Card refused, trying again" : "Due"} ${formatDate(p.nextAttemptAt || p.dueAt)}` : PLAN_STATUS[p.status] || p.status}
                            {p.lateFee > 0 ? ` · ${currency(p.lateFee, p.currency)} late fee` : ""}
                          </p>
                        </div>
                        <span className="tabular-nums text-foreground">{currency(p.amount, p.currency)}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-text-tertiary">Refunding everything paid cancels the order and stops the payments still to come.</p>
                </div>
              ) : null}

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
              ) : payment.gateway ? (
                <GatewayPayment label={payment.label} payment={payment.gateway} />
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
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="border-border bg-surface-card text-muted-foreground hover:bg-surface-active hover:text-foreground"
                      disabled={Boolean(sending)}
                    >
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                      {sending ? "Sending…" : "Send"}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-44">
                    <DropdownMenuItem disabled={!order.email || !canCancel} onSelect={() => handleSend("tickets")}>
                      <Ticket className="h-4 w-4" /> Email Tickets
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!order.email} onSelect={() => handleSend("receipt")}>
                      <Receipt className="h-4 w-4" /> Email Receipt
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!order.email || !(order.total > 0)} onSelect={() => handleSend("invoice")}>
                      <FileText className="h-4 w-4" /> Email Invoice
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={!(order.total > 0)} onSelect={handleInvoice}>
                      <ExternalLink className="h-4 w-4" /> Open Invoice
                    </DropdownMenuItem>
                    {onReissued ? (
                      <DropdownMenuItem disabled={!canCancel} onSelect={() => setReissueOpen(true)}>
                        <QrCode className="h-4 w-4" /> Replace Ticket Code
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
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
                          -{money(r.amount)}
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
                            {e.amount != null ? ` · ${money(e.amount)}` : ""}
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
        paid={paid}
      />

      <Dialog open={reissueOpen} onOpenChange={(open) => !reissuing && setReissueOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replace Ticket Code</DialogTitle>
            <DialogDescription>
              Use this when a ticket was lost or shared. The code {order.name || "this buyer"} has now stops working at the door, on paper and in phone wallets too
              {order.email ? `, and we email a new one to ${order.email}.` : ". This order has no email address, so give them the new code yourself."} The order number changes as well.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={reissuing} onClick={() => setReissueOpen(false)}>
              Cancel
            </Button>
            <Button disabled={reissuing} onClick={handleReissue}>
              {reissuing ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />} Replace Code
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                {ref(order.id)}
              </span>{" "}
              from{" "}
              <span className="font-medium text-foreground">
                {order.name || "this buyer"}
              </span>
              ? The buyer loses their tickets, which go back on sale{onPlan ? ", payments still due are stopped" : ""}, and no money is returned. To return it, refund the order first. This can&apos;t be undone.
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
  onReissued,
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
            onReissued={onReissued}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export default OrderDetailDrawer;
