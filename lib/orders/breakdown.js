import { linesName, orderLines } from "./lines.js";

// What an order's total is made of, line by line, for the order screen, receipts and invoices. Pure.

const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const names = (items) => (Array.isArray(items) ? items : []).map((i) => i?.name || i?.label).filter(Boolean).join(", ");

function listedLines(row) {
  const meta = row.metadata;
  const tickets = orderLines(row);
  const lines = [];
  const matches = round(tickets.reduce((sum, t) => sum + t.unit * t.qty, 0)) === round(meta.listed.tickets);
  if (matches) for (const t of tickets) lines.push({ label: t.name, qty: t.qty, unit: t.unit, amount: round(t.unit * t.qty) });
  else lines.push({ label: tickets.map((t) => `${t.qty} × ${t.name}`).join(", "), amount: Number(meta.listed.tickets) || 0 });
  if (meta.listed.addons > 0) lines.push({ label: [names(meta.offerings), names(meta.purchasables)].filter(Boolean).join(", ") || "Add-ons", amount: Number(meta.listed.addons) });
  const change = Number(meta.quantityPrice?.amount) || 0;
  if (change) lines.push({ label: change > 0 ? "Order size price change" : "Quantity discount", amount: change });
  if (meta.listed.slotOff > 0) lines.push({ label: "Time slot price", amount: -Number(meta.listed.slotOff) });
  if (meta.discount?.amount > 0) lines.push({ label: `Discount${meta.discount.code ? ` (${meta.discount.code})` : ""}`, amount: -Number(meta.discount.amount) });
  if (meta.group?.amount > 0) lines.push({ label: `Group discount (${meta.group.discountPercent}%)`, amount: -Number(meta.group.amount) });
  if (meta.member?.amount > 0) lines.push({ label: `${meta.member.name} member discount`, amount: -Number(meta.member.amount) });
  return lines;
}

// `row` is a raw event_orders row. The items and any tax on top always add up to its total.
export function orderBreakdown(row) {
  const meta = row?.metadata || {};
  const donation = Number(meta.donation?.amount) || 0;
  const tax = meta.tax || null;
  const added = tax && !tax.inclusive ? Number(tax.amount) || 0 : 0;
  const goods = round(Number(row?.total || 0) - donation - added);
  // A group booking shares one payment, and older orders have no breakdown: those get one line for the tickets.
  let items = meta.listed && !meta.group?.id ? listedLines(row) : [];
  if (!items.length || round(items.reduce((n, l) => n + l.amount, 0)) !== goods) {
    const lines = orderLines(row);
    const what = lines.length > 1 ? linesName(lines) : `${row?.quantity || 1} × ${row?.ticket_name || "Ticket"}`;
    items = [{ label: what, amount: goods }];
  }
  if (donation > 0) items.push({ label: meta.donation?.cause ? `Donation: ${meta.donation.cause}` : "Donation", amount: donation });
  return {
    items,
    tax: tax ? { inclusive: Boolean(tax.inclusive), amount: Number(tax.amount) || 0, lines: (tax.lines || []).map(({ name, percent, amount }) => ({ name, percent, amount })) } : null,
  };
}
