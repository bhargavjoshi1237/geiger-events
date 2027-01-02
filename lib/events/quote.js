import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { quantityChange } from "./dynamic_pricing.js";
import { computeTax, shareOut } from "./tax.js";

// The one place an order's money is added up. The page shows it, the server charges it and the order records it, so the three always agree.
// Amounts inside a quote are whole numbers of the currency's smallest unit. Pure.

const pct = (amount, percent) => Math.round((amount * percent) / 100);

// `ticketSubtotal`, `addonUnit`, `codeAmount`, `groupAmount` and `donation` arrive in the currency's main unit; `member` is memberBenefits() or null.
export function buildQuote(event, { currency, ticketSubtotal, addonUnit = 0, qty, codeAmount = 0, groupAmount = 0, donation = 0, member = null }) {
  const minor = (n) => toMinorUnits(Number(n) || 0, currency);
  const tickets = Math.max(0, minor(ticketSubtotal));
  const addons = Math.max(0, minor(addonUnit)) * qty;
  // A time slot can lower the price; that comes off with the discounts.
  const slotOff = Math.max(0, minor(-addonUnit)) * qty;

  const change = minor(quantityChange(event, { qty, ticketSubtotal }));
  const surcharge = Math.max(0, change);
  const goods = tickets + surcharge + addons;

  const cap = (amount, taken) => Math.max(0, Math.min(amount, goods - taken));
  const offer = cap(Math.max(0, -change), 0);
  const slot = cap(slotOff, offer);
  const code = cap(minor(codeAmount), offer + slot);
  const group = cap(minor(groupAmount), offer + slot + code);
  const before = offer + slot + code + group;
  const memberTickets = member?.percent > 0 ? pct(Math.max(0, tickets + surcharge - before), member.percent) : 0;
  const memberAddons = member?.freeAddons ? addons : 0;
  const memberOff = cap(memberTickets + memberAddons, before);
  const off = before + memberOff;

  // Tax is worked on what is really paid: each discount comes off tickets and add-ons in proportion, free add-ons off the add-ons.
  const shared = off - Math.min(memberAddons, memberOff);
  const addonsLeft = addons - (memberOff > 0 ? memberAddons : 0);
  const [ticketsOff, addonsOff] = shareOut(shared, [tickets + surcharge, addonsLeft]);
  const tax = computeTax(event?.tax, { tickets: tickets + surcharge - ticketsOff, addons: addonsLeft - addonsOff });

  const gift = Math.max(0, minor(donation));
  return {
    currency,
    tickets,
    addons,
    surcharge,
    donation: gift,
    reductions: { offer, slot, code, group, member: memberOff },
    off,
    tax,
    total: goods - off + tax.added + gift,
  };
}

export const major = (quote, amount) => fromMinorUnits(amount, quote.currency);

// The quote as the lines a payment is opened with, plus one amount off. `tickets` is [{ name, unit, qty }], `addons` is [{ name, amount, quantity }] in minor units.
export function stripeLines(quote, { eventName, tickets, addons, donationName }) {
  const minor = (n) => toMinorUnits(n, quote.currency);
  const listed = tickets.map((t) => ({ name: `${t.name} · ${eventName}`, amount: minor(t.unit), quantity: t.qty }));
  const adds = listed.reduce((sum, item) => sum + item.amount * item.quantity, 0) === quote.tickets;
  const names = tickets.map((t) => (tickets.length > 1 || t.qty > 1 ? `${t.qty} × ${t.name}` : t.name)).join(", ");
  const items = adds ? listed : [{ name: `${names} · ${eventName}`, amount: quote.tickets, quantity: 1 }];
  const extras = addons.reduce((sum, item) => sum + item.amount * item.quantity, 0) === quote.addons ? addons : [{ name: "Add-ons", amount: quote.addons, quantity: 1 }];
  items.push(...extras);
  if (quote.surcharge > 0) items.push({ name: "Order size price change", amount: quote.surcharge, quantity: 1 });
  if (quote.tax.added > 0) {
    for (const line of quote.tax.lines) items.push({ name: `${line.name} (${line.percent}%)`, amount: line.amount, quantity: 1 });
  }
  if (quote.donation > 0) items.push({ name: donationName, amount: quote.donation, quantity: 1 });
  return items.filter((item) => item.amount > 0).map((item) => ({ ...item, name: String(item.name).slice(0, 250) }));
}

const taxRecord = (quote, amounts) => ({
  inclusive: quote.tax.inclusive,
  amount: major(quote, amounts.reduce((sum, n) => sum + n, 0)),
  lines: quote.tax.lines.map((line, i) => ({ name: line.name, percent: line.percent, amount: major(quote, amounts[i]) })),
});

// What the order keeps about its money, in the main unit, under the keys orders already use.
export function orderRecord(quote, { event, qty, unit, lines = null, earlybird = 0, discount = null, group = null, member = null }) {
  const of = (amount) => major(quote, amount);
  const { reductions } = quote;
  return {
    currency: quote.currency,
    ...(earlybird > 0 ? { earlybird: lines ? { amount: earlybird } : { perTicket: earlybird / qty, amount: earlybird } } : {}),
    ...(discount && reductions.code > 0 ? { discount: { ...discount, amount: of(reductions.code) } } : {}),
    ...(group ? { group: { discountPercent: group.discountPercent, amount: of(reductions.group) } } : {}),
    ...(member && reductions.member > 0 ? { member: { id: member.planId, portalId: member.portalId || "", name: member.planName, percent: member.percent, amount: of(reductions.member) } } : {}),
    ...(reductions.offer > 0 || quote.surcharge > 0 ? { quantityPrice: { amount: of(quote.surcharge - reductions.offer) } } : {}),
    ...(quote.donation > 0 ? { donation: { amount: of(quote.donation), cause: event.donation?.cause || "" } } : {}),
    ...(quote.tax.lines.length ? { tax: { ...taxRecord(quote, quote.tax.lines.map((l) => l.amount)), taxNumber: event.tax?.taxNumber || "" } } : {}),
    // What the discounts came off, so an invoice can list it all.
    listed: { tickets: of(quote.tickets), addons: of(quote.addons), ...(reductions.slot > 0 ? { slotOff: of(reductions.slot) } : {}) },
    ...(lines ? { lines: lines.map(({ seatIds: _seats, ...line }) => line) } : {}),
    unitPaid: unit,
  };
}

// A group booking is one order per attendee: the total and its tax split evenly, odd units and the donation on the first.
export function groupRows(quote, count) {
  const even = (amount) => {
    const each = Math.floor(amount / count);
    return Array.from({ length: count }, (_, i) => (i === 0 ? amount - each * (count - 1) : each));
  };
  const totals = even(quote.total - quote.donation);
  const taxes = quote.tax.lines.map((line) => even(line.amount));
  const paid = totals.map((total, i) => total + (i === 0 ? quote.donation : 0));
  // Paid in another currency, each order keeps its own part of that payment, so refunding one never returns the whole.
  const { charge } = quote;
  const parts = charge ? shareOut(toMinorUnits(charge.amount, charge.currency), paid) : [];
  return paid.map((total, i) => ({
    total: major(quote, total),
    record: {
      ...(quote.tax.lines.length ? { tax: taxRecord(quote, taxes.map((row) => row[i])) } : {}),
      ...(charge ? { charge: { ...charge, amount: fromMinorUnits(parts[i], charge.currency) } } : {}),
    },
  }));
}

// The part of a quote that travels to the booking, through the payment's metadata when the order is paid.
export const storedQuote = (quote, { unit, record, bundle = null, plan = null, charge = null }) => ({
  currency: quote.currency,
  total: quote.total,
  donation: quote.donation,
  tax: quote.tax.lines.length ? { inclusive: quote.tax.inclusive, lines: quote.tax.lines.map(({ name, percent, amount }) => ({ name, percent, amount })) } : null,
  unit,
  record,
  ...(bundle ? { bundle } : {}),
  ...(plan ? { plan } : {}),
  ...(charge ? { charge } : {}),
});

// What buy_ticket records: `{ total, unit, record, rows, bundle, unlocked }`. The access code was checked before the buyer paid.
export function bookingQuote(stored, attendees = null) {
  if (!stored) return null;
  const quote = { ...stored, tax: stored.tax || { inclusive: false, lines: [] } };
  return {
    total: major(quote, stored.total),
    unit: stored.unit,
    record: { ...stored.record, ...(stored.charge ? { charge: stored.charge } : {}) },
    unlocked: true,
    ...(stored.bundle ? { bundle: stored.bundle } : {}),
    ...(attendees?.length ? { rows: groupRows(quote, attendees.length) } : {}),
  };
}
