import { escapeHtml as esc } from "../sourcing/email.js";
import { orderBreakdown } from "./breakdown.js";
import { moneyText } from "./money.js";

// An order written out as an invoice or receipt. The lines, discounts and tax always add up to the order's total. Pure.

const cents = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// `order` is a raw event_orders row; `event` comes from getSaleEvent.
export function invoiceDocument(order, event, { organisation = "" } = {}) {
  const meta = order.metadata || {};
  const profile = event?.invoiceProfile || {};
  const { items, tax } = orderBreakdown(order);

  return {
    currency: String(meta.currency || event?.payments?.currency || "usd").toLowerCase(),
    seller: {
      name: profile.businessName || organisation || event?.organizer || "The event organiser",
      address: profile.address || "",
      taxId: profile.businessId || meta.tax?.taxNumber || event?.tax?.taxNumber || "",
    },
    buyer: { name: order.buyer_name || "", email: order.buyer_email || "" },
    event: { name: event?.name || "", date: event?.date || "" },
    lines: items,
    tax,
    total: Number(order.total) || 0,
    charge: meta.charge ? { currency: meta.charge.currency, amount: meta.charge.amount } : null,
    footer: profile.receiptFooter || event?.orderSettings?.receiptFooter || "",
  };
}

export const invoiceNumber = (invoice) => `${invoice.prefix || "INV"}-${String(invoice.number).padStart(4, "0")}`;

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
const row = (label, value, style = "") => `<tr><td style="padding:8px 16px 8px 0;${style}">${label}</td><td style="padding:8px 0;text-align:right;white-space:nowrap;${style}">${value}</td></tr>`;

// The money table, shared by the page and the email. `refunded` is what has gone back since.
export function invoiceTable(doc, { refunded = 0 } = {}) {
  const money = (n) => esc(moneyText(n, doc.currency));
  const rows = doc.lines.map((l) => row(`${esc(l.label)}${l.qty ? ` <span style="opacity:.65">${l.qty} × ${money(l.unit)}</span>` : ""}`, money(l.amount), "border-bottom:1px solid #8883"));
  const taxes = (doc.tax?.lines || []).map((t) => row(`${doc.tax.inclusive ? "Includes " : ""}${esc(t.name)} ${t.percent}%`, money(t.amount), "opacity:.75"));
  const strong = "font-weight:600;font-size:16px";
  return `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.5">${rows.join("")}${doc.tax?.inclusive ? "" : taxes.join("")}${row("Total", money(doc.total), strong)}${doc.tax?.inclusive ? taxes.join("") : ""}${
    doc.charge ? row("Charged to the card", esc(moneyText(doc.charge.amount, doc.charge.currency)), "opacity:.75") : ""
  }${refunded > 0 ? row("Refunded", `-${money(refunded)}`) + row("Paid after refunds", money(cents(doc.total - refunded)), "font-weight:600") : ""}</table>`;
}

const lines = (text) => esc(text).replace(/\n/g, "<br>");

// A page of its own that prints cleanly.
export function invoicePage(doc, { number = "", reference, issuedAt, refunded = 0 }) {
  const title = number ? `Invoice ${number}` : `Receipt ${reference}`;
  const party = (label, body) => `<div style="flex:1;min-width:200px"><p style="margin:0 0 4px;font-size:12px;opacity:.65">${label}</p><p style="margin:0;font-size:14px;line-height:1.5">${body}</p></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title><style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:680px;margin:0 auto;padding:32px 20px}button{font:inherit;font-size:14px;padding:8px 16px;border-radius:8px;border:1px solid #8886;background:transparent;color:inherit;cursor:pointer}@media print{button{display:none}main{padding:0}}</style></head><body><main>
<div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start"><div><h1 style="margin:0;font-size:22px">${esc(title)}</h1><p style="margin:4px 0 0;font-size:14px;opacity:.75">${esc([day(issuedAt), number ? `Order ${reference}` : ""].filter(Boolean).join(" · "))}</p></div><button onclick="print()">Print or save</button></div>
<div style="display:flex;flex-wrap:wrap;gap:24px;margin:28px 0">${party("From", [`<strong>${esc(doc.seller.name)}</strong>`, lines(doc.seller.address), doc.seller.taxId ? `Tax ID: ${esc(doc.seller.taxId)}` : ""].filter(Boolean).join("<br>"))}${party("To", [esc(doc.buyer.name), esc(doc.buyer.email)].filter(Boolean).join("<br>"))}${party("Event", [esc(doc.event.name), esc(day(doc.event.date))].filter(Boolean).join("<br>"))}</div>
${invoiceTable(doc, { refunded })}
${doc.footer ? `<p style="margin:28px 0 0;font-size:13px;line-height:1.5;opacity:.75">${lines(doc.footer)}</p>` : ""}
</main></body></html>`;
}
