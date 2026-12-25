"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Loader2, WifiOff } from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { cn } from "@/lib/utils";
import { doorRequest, menuTotal, newSaleId, slotsFor, useDoorMenu } from "@/lib/checkin/door_sale";
import { checkinStats } from "@/lib/supabase/checkin";
import { describeOutcome } from "@/lib/checkin/offline/feedback";
import { useCheckinEngine } from "@/lib/checkin/offline/use_checkin_engine";
import { useCheckinServiceWorker } from "@/lib/checkin/offline/sw_client";
import { AccessGate } from "@/components/checkin_routes/access_gate";
import { CardPayment } from "@/components/checkin_routes/card_payment";
import { OfflineBanner } from "@/components/checkin_routes/offline_banner";
import { RouteShell } from "@/components/checkin_routes/route_shell";
import { StaffEvent } from "@/components/checkin_routes/staff_event";
import { QuantityStepper, SlotSelect, TicketChoice } from "@/components/checkin_routes/ticket_choice";

const METHOD_HINT = {
  cash: "Take the cash first. The order is saved as paid in cash.",
  online: "The guest pays by card on their own phone. The money goes to the organiser's Stripe account.",
  card: "Take the payment on your own card terminal first. This app doesn't charge the card; it saves the order as paid by card.",
  comp: "The order is saved as free of charge.",
};
const PAID_BY = { cash: "paid in cash", online: "paid by card", card: "paid on another card terminal", comp: "free of charge" };

const EMPTY = { ticketId: "", slotId: "", qty: 1, method: "" };

function Receipt({ receipt, money, onNext }) {
  return (
    <div className="mx-auto max-w-sm space-y-5 pt-8 text-center">
      {receipt.error ? (
        <div className="space-y-1" role="alert">
          <p className="text-lg font-semibold text-red-700 dark:text-red-300">Not sold</p>
          <p className="text-sm text-text-secondary">{receipt.error}</p>
        </div>
      ) : (
        <>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <div className="space-y-1">
            <p className="text-lg font-semibold text-foreground">{receipt.admitted ? "Sold and checked in" : "Sold"}</p>
            <p className="text-sm text-text-secondary">
              {receipt.quantity} × {receipt.ticket} · {receipt.total > 0 ? `${money(receipt.total)}, ${PAID_BY[receipt.method] || "paid"}` : "Free"} · {receipt.name || "Walk-in"}
            </p>
            {receipt.note ? <p className="text-xs text-amber-700 dark:text-amber-300">{receipt.note}</p> : null}
          </div>
        </>
      )}
      <Button className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" onClick={onNext}>
        New sale
      </Button>
    </div>
  );
}

function DoorPos({ eventId, code, role, exit, event }) {
  const { engine, status } = useCheckinEngine({ eventId, code, role, route: "door" });
  const { menu, error: menuError, money, reload } = useDoorMenu({ eventId, code, online: status.online });
  const [choice, setChoice] = useState(EMPTY);
  const [saleId, setSaleId] = useState(newSaleId);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState("");
  const [confirmComp, setConfirmComp] = useState(false);
  const [payment, setPayment] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [stats, setStats] = useState(null);

  // The first ticket that can be sold is chosen until staff pick another.
  const sellable = (menu?.tickets || []).filter((t) => !t.problem && t.left !== 0 && menuTotal(t, slotsFor(menu, t)[0], 1));
  const ticket = sellable.find((t) => String(t.id) === choice.ticketId) || sellable[0] || null;
  const slots = slotsFor(menu, ticket);
  const slot = slots.find((s) => s.id === choice.slotId) || null;
  const totals = ticket?.totals?.[String(slot?.delta || 0)] || ticket?.totals?.[String(slots[0]?.delta || 0)] || [];
  const max = Math.max(1, Math.min(totals.length, ticket?.left ?? Infinity, slot?.left ?? Infinity));
  const qty = Math.min(choice.qty, max);
  const price = totals[qty - 1] || null;
  const methods = menu?.methods || [];
  const method = methods.some((m) => m.value === choice.method) ? choice.method : methods[0]?.value || "";
  const comp = method === "comp";
  const total = comp ? 0 : price?.total || 0;
  const charges = (price?.total || 0) > 0;

  useEffect(() => {
    if (!status.online) return;
    checkinStats(eventId, code).then((s) => s && setStats(s));
  }, [eventId, code, receipt, status.online]);

  // A different choice is a different sale; pressing the button twice on the same one is not.
  const choose = (patch) => {
    setChoice((c) => ({ ...c, ...patch }));
    setSaleId(newSaleId());
    setProblem("");
  };

  const nextSale = () => {
    setReceipt(null);
    setChoice(EMPTY);
    setSaleId(newSaleId());
    setName("");
    setEmail("");
    setProblem("");
    reload();
  };

  const finish = async (order, paidBy) => {
    let outcome = null;
    if (menu.autoCheckin) {
      // The order is new, so it isn't in the cached guest list; if the line drops now the admission still queues.
      outcome = await engine.admit({ orderId: order.orderId, name: order.name || "Walk-in" }, { method: "door", staff: role?.name || null, trustUnknown: true });
    }
    const admitted = outcome?.kind === "success";
    setPayment(null);
    setReceipt({
      ...order,
      method: paidBy,
      admitted,
      note: !outcome ? "" : admitted ? (outcome.offline ? "The check-in is saved on this device and is sent when the connection is back." : "") : `Not checked in: ${describeOutcome(outcome).title}`,
    });
  };

  const sell = async () => {
    setSubmitting(true);
    setProblem("");
    const res = await doorRequest("sell", { eventId, code, saleId, ticketId: ticket.id, slotId: slot?.id || null, quantity: qty, method, name, email, total });
    if (res.state === "sold") await finish(res, method);
    else if (res.state === "waiting") setPayment(res);
    else {
      setProblem(res.error || "Couldn't complete the sale.");
      if (res.stale || res.closed) reload();
    }
    setSubmitting(false);
  };

  const paymentDone = (res) => {
    if (res.state === "sold") return finish(res, "online");
    setPayment(null);
    setSaleId(newSaleId());
    if (res.state === "cancelled") setProblem("The payment was cancelled. Nothing was charged.");
    else setReceipt({ error: res.error });
  };

  const missing = !ticket
    ? "Nothing to sell"
    : slots.length && !slot
      ? "Choose an entry time."
      : charges && !method
        ? "No way to pay is turned on."
        : menu?.requireEmail && !email.trim()
          ? "Enter the guest's email."
          : "";
  const shell = {
    title: event?.name || status.eventMeta?.name || "Door sales",
    subtitle: role?.name ? `Selling as ${role.name}` : "Door sales",
    count: stats,
    onExit: exit,
    banner: <OfflineBanner status={status} onSync={() => engine.syncNow({ manual: true })} />,
  };

  if (receipt) {
    return (
      <RouteShell {...shell}>
        <Receipt receipt={receipt} money={money} onNext={nextSale} />
      </RouteShell>
    );
  }
  if (payment) {
    return (
      <RouteShell {...shell} onExit={null}>
        <CardPayment eventId={eventId} code={code} sale={payment} amount={money(payment.total)} test={menu?.test} onDone={paymentDone} />
      </RouteShell>
    );
  }

  return (
    <RouteShell {...shell}>
      {!status.online ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          Door sales need a connection, so a ticket is never sold twice. The scanner keeps working without one.
        </div>
      ) : null}
      {!menu ? (
        menuError ? (
          <div className="space-y-4 py-10 text-center">
            <p className="text-sm text-text-secondary">{menuError}</p>
            <Button variant="outline" className="border-border bg-transparent" onClick={reload}>Try again</Button>
          </div>
        ) : status.online ? (
          <div className="flex justify-center py-16">
            <LogoLoading size={48} label="Loading tickets" />
          </div>
        ) : null
      ) : (
        <div className="space-y-5">
          <SectionCard title="Ticket">
            <TicketChoice menu={menu} money={money} value={ticket ? String(ticket.id) : ""} onChange={(ticketId) => choose({ ticketId, slotId: "", qty: 1 })} />
            {slots.length ? (
              <div className="mt-4">
                <Field label="Entry time">
                  <SlotSelect slots={slots} value={slot?.id || ""} onChange={(slotId) => choose({ slotId })} />
                </Field>
              </div>
            ) : null}
          </SectionCard>

          {ticket ? (
            <>
              <SectionCard title="Quantity and payment">
                <div className="space-y-4">
                  <QuantityStepper value={qty} max={max} onChange={(next) => choose({ qty: next })} />
                  {charges ? (
                    methods.length ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {methods.map((m) => (
                            <button
                              key={m.value}
                              type="button"
                              onClick={() => choose({ method: m.value })}
                              aria-pressed={method === m.value}
                              className={cn(
                                "min-h-11 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                                method === m.value ? "border-primary bg-primary/10 text-foreground" : "border-border bg-surface-card text-text-secondary hover:text-foreground",
                              )}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                        <p className="text-xs text-text-tertiary">{METHOD_HINT[method]}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-text-secondary">No way to pay is turned on. Turn one on in Check-in, Door Sales.</p>
                    )
                  ) : null}
                  {charges && menu.cardNote ? <p className="text-xs text-text-tertiary">Card payments through Stripe are off: {menu.cardNote}</p> : null}
                </div>
              </SectionCard>

              <SectionCard title="Guest">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name">
                    <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Walk-in" />
                  </Field>
                  <Field label="Email" hint={menu.requireEmail ? "The ticket is sent here." : "Optional. The ticket is sent here."}>
                    <Input type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" />
                  </Field>
                </div>
              </SectionCard>

              {problem ? <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-200">{problem}</p> : null}

              <div className="sticky bottom-0 -mx-4 border-t border-border bg-background/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-text-secondary">{missing || `${qty} × ${ticket.name}`}</p>
                    <p className="text-xl font-bold tabular-nums text-foreground">{total > 0 ? money(total) : "Free"}</p>
                    {total > 0 && price.tax > 0 ? <p className="text-xs text-text-tertiary">{price.taxIncluded ? "Includes" : "With"} {money(price.tax)} tax</p> : null}
                  </div>
                  <Button
                    className="h-12 shrink-0 bg-primary px-6 text-base text-primary-foreground hover:bg-primary/90"
                    disabled={submitting || !status.online || Boolean(missing)}
                    onClick={() => (comp && charges ? setConfirmComp(true) : sell())}
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {method === "online" && charges ? "Show payment code" : menu.autoCheckin ? "Sell and check in" : "Sell"}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-center text-sm text-text-secondary">No ticket can be sold here right now.</p>
          )}
        </div>
      )}

      <Dialog open={confirmComp} onOpenChange={setConfirmComp}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Give {qty === 1 ? "this ticket" : `these ${qty} tickets`} away?</DialogTitle>
            <DialogDescription>
              {qty} × {ticket?.name}, free of charge. No payment is taken.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="border-border bg-transparent" onClick={() => setConfirmComp(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={submitting}
              onClick={async () => {
                await sell();
                setConfirmComp(false);
              }}
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Give free of charge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RouteShell>
  );
}

export default function DoorSalesPage() {
  const params = useParams();
  const eventId = Array.isArray(params?.eventId) ? params.eventId[0] : params?.eventId;
  useCheckinServiceWorker("door");

  return (
    <AccessGate eventId={eventId} title="Door sales" subtitle="Enter the staff access code to sell at the door." require="canSell" codeType="staff">
      {({ code, role, exit }) => (
        <StaffEvent eventId={eventId} code={code}>
          {(event) => <DoorPos eventId={eventId} code={code} role={role} exit={exit} event={event} />}
        </StaffEvent>
      )}
    </AccessGate>
  );
}
