"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Loader2 } from "lucide-react";

import { Button, Textarea } from "@geiger/ui";
import { sumText } from "@/lib/conference/affiliate_money";
import { callJson } from "@/lib/messaging/post_json";
import { moneyText } from "@/lib/orders/money";
import { LabeledField, outline, Section } from "./parts";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const STATE = { pending: "Waiting for approval", approved: "Approved", paid: "Paid", reversed: "Taken back" };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.message(`Copy this ${what.toLowerCase()}`, { description: text, duration: 20000 });
  }
}

// An affiliate's own page: links to share, what they brought, what they've earned and been paid.
export function AffiliatePage({ token, initial, organizer }) {
  const [view, setView] = useState(initial);
  const [payTo, setPayTo] = useState(initial.payTo);
  const [busy, setBusy] = useState("");
  const save = async (action, body, done) => {
    setBusy(action);
    const res = await callJson(`/e/affiliate/${encodeURIComponent(token)}/save`, { body });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setView(res.view);
    toast.success(done);
  };
  const { balances } = view;
  const totals = [
    ["Waiting for approval", sumText(balances, (b) => b.pending)],
    ["Approved, not paid yet", sumText(balances, (b) => b.approved)],
    ["Paid to you", sumText(balances, (b) => b.paid)],
  ];
  const owed = balances.filter((b) => b.owedBack > 0);

  return (
    <div className="space-y-6">
      {view.status === "suspended" ? <p className="rounded-xl border border-border bg-surface-subtle p-4 text-sm text-text-secondary">{organizer} has paused your account, so your links don&apos;t earn right now.</p> : null}
      {view.status === "invited" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle p-4">
          <p className="max-w-prose text-sm text-foreground">{organizer} invited you to earn commission on tickets sold through your links.</p>
          <Button className="h-11 sm:h-9" disabled={Boolean(busy)} onClick={() => save("accept", { accept: true }, "You're in.")}>{busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Accept</Button>
        </div>
      ) : null}

      <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
        {totals.map(([label, value]) => (
          <div key={label} className="space-y-1 bg-surface-subtle p-4">
            <dt className="text-sm text-text-secondary">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {owed.length ? <p className="text-sm text-text-secondary">Some orders were refunded after you were paid for them, so {sumText(owed, (b) => b.owedBack)} comes off your next payout.</p> : null}

      <Section title="Your links" hint="Share the link for an event. Tickets bought through it count for you.">
        {view.links.length ? (
          <ul className="space-y-3">
            {view.links.map((l) => (
              <li key={l.id} className="space-y-3 rounded-lg border border-border bg-surface-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{l.event}</p>
                    <p className="text-sm text-text-secondary">{[l.when, l.rate, l.tier ? `${l.tier} tier` : ""].filter(Boolean).join(" · ")}</p>
                  </div>
                  {l.live ? null : <span className="text-xs text-text-tertiary">{l.soon ? `Starts earning ${l.soon}` : "Not earning now"}</span>}
                </div>
                {l.rates.length ? (
                  <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                    {l.rates.map((r, i) => (
                      <div key={`${r.ticket}-${i}`} className="flex justify-between gap-3">
                        <dt className="min-w-0 truncate text-text-secondary">{r.ticket}</dt>
                        <dd className="shrink-0 tabular-nums text-foreground">{r.rate || "No commission"}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {l.until ? <p className="text-sm text-text-secondary">Orders count until {l.until}.</p> : null}
                {l.live ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 basis-60 truncate rounded-md bg-surface-subtle px-3 py-2 text-xs text-text-secondary">{l.url}</code>
                    <Button variant="outline" className={`h-11 sm:h-9 ${outline}`} onClick={() => copy(l.url, "Link")}><Copy className="h-4 w-4" /> Copy Link</Button>
                    {l.code ? <Button variant="outline" className={`h-11 sm:h-9 ${outline}`} onClick={() => copy(l.code, "Code")}><Copy className="h-4 w-4" /> Code {l.code}</Button> : null}
                  </div>
                ) : null}
                <p className="text-sm tabular-nums text-text-secondary">{count(l.clicks, "visit", "visits")}, {count(l.orders, "order", "orders")}{l.earned.length ? `, ${sumText(l.earned, (e) => e.amount)} earned` : ""}</p>
                {l.live ? <p className="text-xs text-text-tertiary">Someone who opens your link and buys within {count(l.days, "day", "days")} counts for you, unless they open another affiliate&apos;s link later. Some browsers forget after 7 days.</p> : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-text-secondary">{organizer} hasn&apos;t added you to an event yet.</p>}
      </Section>

      <Section title="Your sales" hint={view.sales.length >= 100 ? "The latest 100." : undefined}>
        {view.sales.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
            {view.sales.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{s.event}</p>
                  <p className="text-xs text-text-secondary">{day(s.at)}, {count(s.tickets, "ticket", "tickets")}{s.takenBack ? `, ${moneyText(s.takenBack, s.currency)} taken back after a refund` : ""}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-sm font-medium tabular-nums ${s.state === "reversed" ? "text-text-tertiary line-through" : "text-foreground"}`}>{moneyText(s.amount, s.currency)}</p>
                  <p className="text-xs text-text-secondary">{STATE[s.state] || s.state}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-text-secondary">No sales yet. They show up here as soon as someone buys through your link.</p>}
      </Section>

      <Section title="Payouts" hint={`${organizer} pays you directly. This is what they've recorded as sent.`}>
        {view.payouts.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
            {view.payouts.map((x) => (
              <li key={x.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{day(x.at)}</p>
                  <p className="break-words text-xs text-text-secondary">{[x.method === "manual" ? "" : x.method, x.reference].filter(Boolean).join(", ")}</p>
                </div>
                <p className="shrink-0 text-sm font-medium tabular-nums text-foreground">{moneyText(x.amount, x.currency)}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-text-secondary">Nothing paid out yet.</p>}
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save("pay", { payTo }, "Saved."); }}>
          <LabeledField label="How you'd like to be paid" hint={`Only ${organizer} sees this. Never put a password or a card number here.`} htmlFor="aff-pay">
            <Textarea id="aff-pay" rows={3} maxLength={500} value={payTo} onChange={(e) => setPayTo(e.target.value)} placeholder="e.g. PayPal: name@example.com" />
          </LabeledField>
          <Button type="submit" className="h-11 sm:h-9" disabled={Boolean(busy) || payTo.trim() === view.payTo}>{busy === "pay" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save</Button>
        </form>
      </Section>
    </div>
  );
}
