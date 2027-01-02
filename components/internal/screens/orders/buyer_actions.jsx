"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CreditCard, FileText, Loader2, PencilLine, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { moneyText } from "@/lib/orders/money";
import { portalFetch, portalUrl } from "@/lib/portal/portal_fetch";

import { SeatChange } from "./seat_change";
import { WalletButtons } from "./wallet_buttons";

const OUTLINE = "w-full border-border bg-surface-card text-foreground hover:bg-surface-hover";

async function call(path, body) {
  try {
    const res = await portalFetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...data } : { ok: false, error: data.error || "Something went wrong. Please try again." };
  } catch (e) {
    console.error("[buyer.actions]", e);
    return { ok: false, error: "We couldn't reach the server. Check your connection and try again." };
  }
}

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }) : "");

const PAYMENT_STATUS = { paid: "Paid", charging: "Being taken now", cancelled: "Cancelled", failed: "Card refused" };

// The payments of an order that is paid in parts: what's paid, what's next, and a way to pay one the card refused.
function PlanBox({ plan }) {
  const { currency, payments, paid, total, next, refused, status } = plan;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-card p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-medium text-foreground">Payment plan</p>
        <p className="text-xs tabular-nums text-text-secondary">
          {moneyText(paid, currency)} of {moneyText(total, currency)} paid
        </p>
      </div>
      <p className="text-xs text-text-secondary">
        {status === "done" ? "Everything is paid." : null}
        {status === "stopped" ? "This plan was stopped, so no more payments will be taken." : null}
        {next && !refused ? `Next payment: ${moneyText(next.owed, currency)} on ${day(next.date)}, taken from the card you used.` : null}
        {refused ? `Your card was refused for ${moneyText(refused.owed, currency)}.${refused.status === "scheduled" ? ` We'll try again on ${day(refused.date)}, or you can pay it now.` : " Please pay it now to keep your tickets."}` : null}
      </p>
      {refused?.payPath ? (
        <Button asChild size="sm" className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
          <a href={portalUrl(refused.payPath)}>
            <CreditCard className="h-4 w-4" /> Pay {moneyText(refused.owed, currency)}
          </a>
        </Button>
      ) : null}
      <ul className="divide-y divide-border border-t border-border">
        {payments.map((p) => (
          <li key={p.number} className="flex items-center justify-between gap-3 py-2 text-xs last:pb-0">
            <span className="min-w-0 text-text-secondary">
              {PAYMENT_STATUS[p.status] || (p.attempts > 0 ? "Card refused, trying again" : "Due")} · {day(p.date)}
            </span>
            <span className="shrink-0 tabular-nums text-foreground">{moneyText(p.owed, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RefundNote({ terms, paidByMe }) {
  if (!terms) return null;
  const lines = [];
  if (!terms.allowed) lines.push(terms.reason);
  else lines.push(`You can ask for ${moneyText(terms.amount, terms.currency)} back${terms.keepsFee ? ", the price less the card fee" : ""}.${terms.auto ? " It's refunded straight away." : " The organiser answers your request."}`);
  if (terms.allowed && !paidByMe) lines.push("The money goes back to the person who paid, the way they paid.");
  if (terms.policyText) lines.push(terms.policyText);
  return (
    <div className="space-y-1 text-xs text-text-secondary">
      {lines.map((line) => (
        <p key={line} className="whitespace-pre-line">{line}</p>
      ))}
    </div>
  );
}

function ActionForm({ fields, note, submitLabel, busy, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value || ""])));
  const ready = fields.every((f) => values[f.key].trim());
  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-surface-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) onSubmit(values);
      }}
    >
      {fields.map((f, i) => (
        <label key={f.key} className="block space-y-1.5">
          <span className="text-xs text-text-secondary">{f.label}</span>
          <Input type={f.type || "text"} value={values[f.key]} autoFocus={i === 0} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
        </label>
      ))}
      {note ? <p className="text-xs text-text-secondary">{note}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !ready} className="bg-primary text-primary-foreground hover:bg-primary/90">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {submitLabel}
        </Button>
      </div>
    </form>
  );
}

const transferNote = ({ fee, currency, approval }) =>
  [
    "We email them a link to accept. Until they do, your ticket stays yours. Then they get the whole order with a new code, and yours stops working.",
    fee > 0 ? `The transfer fee is ${moneyText(fee, currency)}, paid by card next. It comes back if the transfer doesn't happen.` : "",
    approval ? "The organiser has to approve it too." : "",
  ]
    .filter(Boolean)
    .join(" ");

const offerUntil = ({ expiresAt, timezone }) => {
  try {
    return new Date(expiresAt).toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: timezone || undefined });
  } catch {
    return new Date(expiresAt).toLocaleString("en-US");
  }
};

// A transfer that isn't finished, with what the holder can still do about it.
function OpenTransfer({ open, busy, onResend, onCancel }) {
  const who = open.toName || open.toEmail;
  const text = {
    Offered: `Waiting for them to accept, until ${offerUntil(open)}. Your ticket works until they do.`,
    Pending: "They accepted. Your ticket works until the organiser approves the transfer.",
    "Awaiting payment": "Not sent yet: we're waiting for the transfer fee. If you've just paid it, check again in a minute.",
  }[open.status];
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-card p-3 text-sm">
      <div>
        <p className="break-words font-medium text-foreground">Transfer to {who}</p>
        <p className="mt-0.5 text-xs text-text-secondary">{text}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {open.status === "Offered" ? (
          <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={onResend}>
            {busy === "resend" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Email It Again
          </Button>
        ) : null}
        <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={onCancel}>
          {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Cancel Transfer
        </Button>
      </div>
    </div>
  );
}

const NOT_EMAILED = "The offer is saved, but we couldn't email them. Please use \"Email It Again\" in a minute.";

// What a buyer can do with their own order: see its payment plan and refund terms, transfer it, change the name on it and open the invoice.
// `refundPanel` is the portal's own refund form, shown while the organiser's rules allow a refund.
export function BuyerActions({ order, onChanged, refundPanel = null }) {
  const [options, setOptions] = useState(null);
  const [refund, setRefund] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const id = order?.id;

  const load = useCallback(async () => {
    const query = `?orderId=${encodeURIComponent(id)}`;
    const [transfer, terms] = await Promise.all([call(`/api/portal/transfer${query}`), call(`/api/portal/refund${query}`)]);
    return { transfer, terms };
  }, [id]);

  const show = useCallback(({ transfer, terms }) => {
    setError(transfer.ok && terms.ok ? "" : transfer.error || terms.error);
    setOptions(transfer.ok ? transfer : null);
    setRefund(terms.ok ? terms : null);
  }, []);

  useEffect(() => {
    let alive = true;
    load().then((res) => alive && show(res));
    return () => {
      alive = false;
    };
  }, [load, show]);

  const openInvoice = async () => {
    // Opened before the request, or the browser blocks the new tab.
    const tab = window.open("", "_blank");
    setBusy("invoice");
    const res = await call("/api/portal/invoice", { orderId: id });
    setBusy("");
    if (!res.ok || !res.url) {
      tab?.close();
      toast.error(res.error || "We couldn't open your invoice. Please try again.");
    } else if (tab) tab.location.href = res.url;
    else window.location.href = res.url;
  };

  const act = async (body, done) => {
    setBusy(body.action);
    const res = await call("/api/portal/transfer", { orderId: id, ...body });
    if (res.url) {
      window.location.href = res.url;
      return;
    }
    setBusy("");
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setOpen("");
    if (res.emailed === false) toast.warning(NOT_EMAILED);
    else toast.success(done(res));
    onChanged?.();
    show(await load());
  };

  if (!options && !refund && !error) {
    return (
      <p className="flex items-center gap-2 text-xs text-text-secondary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking what you can do with this order…
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {order.status === "confirmed" ? <WalletButtons orderId={id} /> : null}
      {options?.plan ? <PlanBox plan={options.plan} /> : null}
      {order.status === "confirmed" && order.seatLabel ? <SeatChange orderId={id} className={OUTLINE} onChanged={onChanged} /> : null}
      {options?.paidByMe && Number(order.total) > 0 ? (
        <Button type="button" variant="outline" disabled={busy === "invoice"} onClick={openInvoice} className={OUTLINE}>
          {busy === "invoice" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Open Invoice
        </Button>
      ) : null}

      {options?.open ? (
        <OpenTransfer
          open={options.open}
          busy={busy}
          onResend={() => act({ action: "resend" }, () => "Emailed again. The earlier link no longer works.")}
          onCancel={() => act({ action: "cancel" }, (res) => (res.feeReturned ? "Transfer cancelled. The fee goes back to your card." : "Transfer cancelled. The ticket is still yours."))}
        />
      ) : null}

      {options?.transfer.allowed && (!options.open || options.open.status === "Awaiting payment") ? (
        open === "transfer" ? (
          <ActionForm
            fields={[
              { key: "toName", label: "Their name", value: options.open?.toName },
              { key: "toEmail", label: "Their email", type: "email", value: options.open?.toEmail },
            ]}
            note={transferNote(options.transfer)}
            submitLabel={options.transfer.fee > 0 ? "Continue To Payment" : "Send Offer"}
            busy={busy === "transfer"}
            onCancel={() => setOpen("")}
            onSubmit={(values) => act({ action: "transfer", ...values, returnUrl: `${window.location.origin}${portalUrl(`/members?tab=orders&order=${id}`)}` }, () => `We emailed ${values.toEmail} a link to accept.`)}
          />
        ) : (
          <Button type="button" variant="outline" onClick={() => setOpen("transfer")} className={OUTLINE}>
            <Send className="h-4 w-4" /> {options.open ? "Continue The Transfer" : "Transfer To Someone Else"}
          </Button>
        )
      ) : null}

      {options?.rename.allowed ? (
        open === "rename" ? (
          <ActionForm
            fields={[{ key: "name", label: "Name on the order", value: order.buyerName }]}
            submitLabel="Save"
            busy={busy === "rename"}
            onCancel={() => setOpen("")}
            onSubmit={(values) => act({ action: "rename", ...values }, () => "Name changed.")}
          />
        ) : (
          <Button type="button" variant="outline" onClick={() => setOpen("rename")} className={OUTLINE}>
            <PencilLine className="h-4 w-4" /> Change The Name
          </Button>
        )
      ) : null}

      {options && !options.transfer.allowed && options.transfer.reason ? <p className="text-xs text-text-secondary">{options.transfer.reason}</p> : null}
      {order.refund || refund?.allowed ? refundPanel : null}
      {order.paid ? <RefundNote terms={refund} paidByMe={options?.paidByMe !== false} /> : null}
      {error ? <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
