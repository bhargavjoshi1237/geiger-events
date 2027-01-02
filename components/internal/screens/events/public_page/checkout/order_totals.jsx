"use client";

import { earlybirdLabel } from "@/lib/events/earlybird";
import { major } from "@/lib/events/quote";
import { taxLabel } from "@/lib/events/tax";
import { buildPurchasableSelections } from "@/lib/events/purchasables";
import { restrictedNote, seatLine } from "@/lib/seating/seat_rules";
import { cn } from "@/lib/utils";

import { buildSelections } from "./order_payload";

const seatDetail = (seats, sections) => [seatLine(seats, sections), restrictedNote(seats)].filter(Boolean).join(" · ");

function placeDetail(seatSel) {
  if (seatSel?.standing) return `Standing · ${seatSel.standing.name}`;
  return seatDetail(seatSel?.seats, seatSel?.sections);
}

// The tickets themselves: one line, or one for each ticket a mixed order holds.
function ticketLines({ ticket, qty, price, lines, seatSel, money }) {
  if (!lines) {
    return [{ key: "tickets", label: ticket?.name || "Tickets", count: qty, value: money(price * qty), detail: placeDetail(seatSel) }];
  }
  return lines.map((line) => ({
    key: `ticket-${line.ticketId}`,
    label: line.name,
    count: line.qty,
    showOne: true,
    value: line.price > 0 ? money(line.price * line.qty) : "Free",
    detail: seatDetail(seatSel.seats.filter((seat) => line.seatIds.includes(seat.id)), seatSel.sections),
  }));
}

// Every line the order is made of, add-ons by name so the summary matches the Stripe receipt.
function orderLines(event, checkout) {
  const {
    qty,
    lines: mixed,
    ebReduction,
    offerings,
    selections,
    selectedSlot,
    visiblePurs,
    purSelections,
    addonUnit,
    discountAmount,
    appliedDiscount,
    groupDiscount,
    gCfg,
    donationAmount,
    member,
    quote,
    money,
  } = checkout;
  const credit = (n) => `−${money(n)}`;

  const lines = ticketLines(checkout);
  const earlybird = mixed ? mixed.reduce((sum, line) => sum + (line.price - line.unit) * line.qty, 0) : ebReduction * qty;
  if (earlybird > 0) {
    lines.push({
      key: "earlybird",
      label: `Early bird (${earlybirdLabel(event)})`,
      value: credit(earlybird),
      credit: true,
    });
  }

  let itemized = 0;
  for (const o of buildSelections(offerings, selections)) {
    for (const choice of o.choices) {
      itemized += choice.price;
      lines.push({
        key: `offering-${o.offering}-${choice.label}`,
        label: `${o.offering}: ${choice.label}`,
        count: qty,
        value: choice.price > 0 ? money(choice.price * qty) : "Free",
      });
    }
  }
  for (const p of buildPurchasableSelections(visiblePurs, purSelections)) {
    itemized += p.total;
    lines.push({
      key: p.id,
      label: p.name,
      count: p.quantity * qty,
      value: p.total > 0 ? money(p.total * qty) : "Free",
    });
  }
  // What's left is the time slot's own price change.
  const rest = Math.round((addonUnit - itemized) * 100) / 100;
  if (rest !== 0) {
    lines.push({
      key: "extras",
      label: selectedSlot?.label ? `Time slot: ${selectedSlot.label}` : "Time slot",
      count: qty,
      value: rest > 0 ? money(rest * qty) : credit(-rest * qty),
      credit: rest < 0,
    });
  }

  if (discountAmount > 0) {
    lines.push({
      key: "discount",
      label: `Discount (${appliedDiscount.code})`,
      value: credit(discountAmount),
      credit: true,
    });
  }
  if (groupDiscount > 0) {
    lines.push({
      key: "group",
      label: `Group discount (${gCfg.discountPercent}%)`,
      value: credit(groupDiscount),
      credit: true,
    });
  }
  const { offer, member: memberOff } = quote.reductions;
  if (offer > 0) lines.push({ key: "quantity", label: "Quantity discount", value: credit(major(quote, offer)), credit: true });
  if (quote.surcharge > 0) lines.push({ key: "surcharge", label: "Order size price change", value: money(major(quote, quote.surcharge)) });
  if (memberOff > 0) lines.push({ key: "member", label: `${member.planName} member discount`, value: credit(major(quote, memberOff)), credit: true });
  if (donationAmount > 0) {
    lines.push({ key: "donation", label: "Donation", value: money(donationAmount) });
  }
  for (const line of quote.tax.lines) {
    lines.push({ key: `tax-${line.id}`, label: taxLabel(line, quote.tax.inclusive), value: money(major(quote, line.amount)), muted: quote.tax.inclusive });
  }
  return lines;
}

function Lines({ lines, className }) {
  return (
    <div className={cn("space-y-1.5 text-text-secondary", className)}>
      {lines.map((line) => (
        <div
          key={line.key}
          className={cn(
            "flex items-baseline justify-between gap-3",
            line.credit && "text-emerald-600 dark:text-emerald-400",
            line.muted && "text-text-tertiary",
          )}
        >
          <span className="min-w-0">
            <span className="block truncate">
              {line.label}
              {line.count > 1 || line.showOne ? (
                <span className="text-text-tertiary"> × {line.count}</span>
              ) : null}
            </span>
            {line.detail ? (
              <span className="mt-0.5 block break-words text-xs text-text-tertiary">{line.detail}</span>
            ) : null}
          </span>
          <span className="shrink-0 tabular-nums">{line.value}</span>
        </div>
      ))}
    </div>
  );
}

function TotalRow({ total, money }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-text-secondary">Total</span>
      <span className="text-lg font-bold tabular-nums text-foreground">
        {total === 0 ? "Free" : money(total)}
      </span>
    </div>
  );
}

export function DetailsTotals({ event, checkout }) {
  const lines = orderLines(event, checkout);
  return (
    <div>
      {lines.length > 1 ? <Lines lines={lines} className="mb-2 text-xs" /> : null}
      <TotalRow total={checkout.total} money={checkout.money} />
    </div>
  );
}

export function OrderSummary({ event, checkout }) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-text-tertiary">
        Order summary
      </p>
      <Lines lines={orderLines(event, checkout)} className="text-sm" />
      <div className="border-t border-border pt-3">
        <TotalRow total={checkout.total} money={checkout.money} />
      </div>
    </div>
  );
}
