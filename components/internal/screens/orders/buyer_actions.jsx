"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileText, Loader2, PencilLine, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { moneyText } from "@/lib/orders/money";
import { portalFetch } from "@/lib/portal/portal_fetch";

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

function RefundNote({ terms }) {
  if (!terms) return null;
  const lines = [];
  if (!terms.allowed) lines.push(terms.reason);
  else lines.push(`You can ask for ${moneyText(terms.amount, terms.currency)} back${terms.keepsFee ? ", the price less the card fee" : ""}.${terms.auto ? " It's refunded straight away." : " The organiser answers your request."}`);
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
    "They get the whole order and a new ticket code. Yours stops working.",
    fee > 0 ? `The transfer fee is ${moneyText(fee, currency)}, paid by card next.` : "",
    approval ? "The organiser has to approve it first." : "",
  ]
    .filter(Boolean)
    .join(" ");

// What a buyer can do with their own order: see the refund terms, transfer it, change the name on it and open the invoice.
export function BuyerActions({ order, onChanged }) {
  const [options, setOptions] = useState(null);
  const [refund, setRefund] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [movedTo, setMovedTo] = useState("");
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
    toast.success(done(res));
    onChanged?.();
    if (res.status === "Completed") setMovedTo(body.toEmail);
    else show(await load());
  };

  if (movedTo) return <p className="text-sm text-text-secondary">This order now belongs to {movedTo}. Your old ticket code no longer works.</p>;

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
      <Button type="button" variant="outline" disabled={busy === "invoice"} onClick={openInvoice} className={OUTLINE}>
        {busy === "invoice" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Open invoice
      </Button>

      {options?.open ? (
        <div className="rounded-xl border border-border bg-surface-card p-3 text-sm">
          <p className="font-medium text-foreground">Transfer to {options.open.toName || options.open.toEmail}</p>
          <p className="mt-0.5 text-xs text-text-secondary">
            {options.open.status === "Pending" ? "Waiting for the organiser. Your ticket works until they approve it." : "Not finished: the transfer fee hasn't been paid."}
          </p>
        </div>
      ) : null}

      {options?.transfer.allowed && options.open?.status !== "Pending" ? (
        open === "transfer" ? (
          <ActionForm
            fields={[
              { key: "toName", label: "Their name", value: options.open?.toName },
              { key: "toEmail", label: "Their email", type: "email", value: options.open?.toEmail },
            ]}
            note={transferNote(options.transfer)}
            submitLabel={options.transfer.fee > 0 ? "Continue to payment" : "Transfer"}
            busy={busy === "transfer"}
            onCancel={() => setOpen("")}
            onSubmit={(values) =>
              act({ action: "transfer", ...values, returnUrl: window.location.href }, (res) => (res.status === "Pending" ? "Sent to the organiser to approve." : `Transferred to ${values.toEmail}.`))
            }
          />
        ) : (
          <Button type="button" variant="outline" onClick={() => setOpen("transfer")} className={OUTLINE}>
            <Send className="h-4 w-4" /> Transfer to someone else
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
            <PencilLine className="h-4 w-4" /> Change the name
          </Button>
        )
      ) : null}

      {options && !options.transfer.allowed && options.transfer.reason ? <p className="text-xs text-text-secondary">{options.transfer.reason}</p> : null}
      {order.paid ? <RefundNote terms={refund} /> : null}
      {error ? <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
