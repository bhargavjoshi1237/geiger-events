"use client";

import React, { useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { LogoLoading } from "@geiger/ui";

import { LoadError, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { orderExtras } from "@/lib/orders/extras";
import { getOrderExtras } from "@/lib/supabase/guest_answers";

import { currency, formatDateTime } from "./constants";

// A question with its answer under it. Long answers wrap instead of being cut off.
export function AnswerList({ answers }) {
  return (
    <dl className="space-y-2.5">
      {answers.map((a, i) => (
        <div key={i}>
          <dt className="text-xs text-text-secondary">{a.question}</dt>
          <dd className="whitespace-pre-wrap break-words text-sm text-foreground">{a.text}</dd>
        </div>
      ))}
    </dl>
  );
}

// Answers given once for the booking, then each attendee's own.
export function Answers({ form, attendees, nameOf }) {
  return (
    <div className="space-y-4">
      {form.length ? <AnswerList answers={form} /> : null}
      {attendees.map((a) => {
        const title = [attendees.length > 1 || a.seat > 0 ? `Attendee ${a.seat + 1}` : "", nameOf?.(a.ticketRef)].filter(Boolean).join(" · ");
        return (
          <div key={a.seat} className={form.length ? "border-t border-border pt-4" : undefined}>
            {title ? <p className="mb-2 text-sm font-medium text-foreground">{title}</p> : null}
            <AnswerList answers={a.answers} />
          </div>
        );
      })}
    </div>
  );
}

function Block({ title, children }) {
  return (
    <div className="rounded-xl border border-border bg-surface-subtle p-4">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-text-secondary">{title}</p>
      {children}
    </div>
  );
}

function Row({ label, note, value }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-foreground">{label}</p>
        {note ? <p className="mt-0.5 text-xs text-text-secondary">{note}</p> : null}
      </div>
      {value ? <span className="shrink-0 tabular-nums text-text-secondary">{value}</span> : null}
    </div>
  );
}

// What an order holds besides its tickets, and what the buyer answered. `showEmpty` says so when there is neither.
export function OrderExtras({ order, showEmpty = false }) {
  const [loaded, setLoaded] = useState({ id: null, extras: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getOrderExtras(order).then((extras) => alive && setLoaded({ id: order.id, extras }));
    return () => {
      alive = false;
    };
  }, [order, attempt]);

  const loading = loaded.id !== order.id;
  const extras = loading ? null : loaded.extras;
  const { slot, bundle, addons } = orderExtras(order, extras?.ticketNames);
  const packages = extras?.packages || [];
  const answered = Boolean(extras?.form.length || extras?.attendees.length);
  const bought = Boolean(slot || bundle || addons.length || packages.length);

  return (
    <div className="space-y-6 empty:hidden">
      {bought ? (
        <Block title="Also in this order">
          <div className="divide-y divide-border">
            {slot ? <Row label={slot.label || "Time slot"} note={slot.label ? "Time slot" : ""} value={slot.start ? formatDateTime(slot.start) : ""} /> : null}
            {packages.map((p) => (
              <Row key={p.id} label={p.name} note={[p.inclusions.map((i) => i.text).filter(Boolean).join(", "), p.details].filter(Boolean).join(". ") || "Package"} />
            ))}
            {bundle ? <Row label={bundle.name} note={bundle.items.map((i) => `${i.qty} × ${i.name}`).join(", ") || "Bundle"} /> : null}
            {addons.map((a, i) => (
              <Row key={i} label={`${a.name} × ${a.quantity}`} value={a.amount ? currency(a.amount, order.currency) : "No charge"} />
            ))}
          </div>
          {addons.some((a) => a.amount) ? <p className="mt-2 text-xs text-text-tertiary">These amounts are part of the total, before any discount.</p> : null}
        </Block>
      ) : null}

      {answered ? (
        <Block title="Answers">
          <Answers form={extras.form} attendees={extras.attendees} nameOf={order.lines.length > 1 ? (id) => extras.ticketNames.get(String(id)) : null} />
        </Block>
      ) : null}

      {loading && showEmpty ? (
        <div className="flex justify-center py-6">
          <LogoLoading size={40} label="Loading answers" />
        </div>
      ) : null}
      {!loading && !extras ? <LoadError what="what the buyer answered" onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {extras && showEmpty && !bought && !answered ? (
        <SectionEmpty compact icon={MessageSquareText} title="Only tickets on this order" description="Add-ons, time slots, packages and answers to your questions show up here." />
      ) : null}
    </div>
  );
}
