import { orderExtras } from "./extras.js";
import { linesName, orderLines } from "./lines.js";

// What an order's total is made of, line by line, for the order screen, receipts and invoices. Pure.

const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// Chosen options and add-ons, each with what it cost. What's left over is the time slot's own price.
function extraLines(row, addons) {
  const { offerings, purchasables, slot } = row.metadata;
  const extras = orderExtras({ offerings, purchasables, quantity: row.quantity }).addons;
  const rest = round(addons - extras.reduce((sum, e) => sum + e.amount, 0));
  // Saved prices that don't add up to what was charged: one line with all the names.
  if (rest < 0 || (rest > 0 && !slot)) return [{ label: extras.map((e) => e.name).join(", ") || "Add-ons", amount: addons }];
  const lines = extras.map((e) => ({ label: e.name, qty: e.quantity, unit: round(e.amount / e.quantity), amount: e.amount }));
  if (rest > 0) lines.push({ label: slot.label ? `Time slot: ${slot.label}` : "Time slot", amount: rest });
  return lines;
}

function listedLines(row) {
  const meta = row.metadata;
  const tickets = orderLines(row);
  const lines = [];
  const matches = round(tickets.reduce((sum, t) => sum + t.unit * t.qty, 0)) === round(meta.listed.tickets);
  if (matches) for (const t of tickets) lines.push({ label: t.name, qty: t.qty, unit: t.unit, amount: round(t.unit * t.qty) });
  else lines.push({ label: tickets.map((t) => `${t.qty} × ${t.name}`).join(", "), amount: Number(meta.listed.tickets) || 0 });
  const addons = Number(meta.listed.addons) || 0;
  if (addons > 0 || meta.offerings || meta.purchasables) lines.push(...extraLines(row, addons));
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
