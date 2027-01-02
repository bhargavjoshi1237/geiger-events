import { sendSuiteEmail } from "@/lib/email/client";
import { getSaleEvent } from "@/lib/events/sale_event";
import { invoiceDocument, invoiceNumber, invoiceTable } from "@/lib/orders/invoice";
import { projectOrganization } from "@/lib/pay/server";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// Server side of invoices and receipts: who the money went to, the frozen invoice, and the email.

const COLUMNS = "id, event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, refunded_total, status, cancelled_at, created_at, metadata, stripe_session_id";
export const orderReference = (id, prefix) => `${prefix || "ORD"}-${String(id).replace(/-/g, "").slice(0, 6).toUpperCase()}`;

async function organisationName(projectId) {
  const id = await projectOrganization(projectId);
  if (!id) return "";
  const { data } = await adminClient().schema("public").from("organizations").select("name").eq("id", id).maybeSingle();
  return data?.name || "";
}

// The order as it was paid. A group booking is one payment spread over an order per person, so it is put back together.
async function paidOrder(orderId) {
  const sb = adminClient();
  const { data: order, error } = await sb.from("event_orders").select(COLUMNS).eq("id", orderId).maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  const groupId = order?.metadata?.group?.id;
  // A transferred ticket's money papers stay with whoever paid.
  const paidBy = order?.metadata?.paidBy;
  if (!groupId) return paidBy ? { ...order, buyer_name: paidBy.name || "", buyer_email: paidBy.email || "" } : order;
  const { data: rows, error: groupError } = await sb.from("event_orders").select(COLUMNS).eq("event_id", order.event_id).eq("metadata->group->>id", groupId).order("created_at").order("id");
  if (groupError) throw new Error(`Load group order: ${groupError.message}`);
  const first = rows.find((r) => Number(r.metadata?.group?.index) === 0) || rows[0];
  const sum = (pick) => Math.round(rows.reduce((n, r) => n + (Number(pick(r)) || 0), 0) * 1000) / 1000;
  const payer = first.metadata.group.organizer || first.buyer_email;
  const tax = first.metadata.tax && {
    ...first.metadata.tax,
    amount: sum((r) => r.metadata?.tax?.amount),
    lines: (first.metadata.tax.lines || []).map((line, i) => ({ ...line, amount: sum((r) => r.metadata?.tax?.lines?.[i]?.amount) })),
  };
  const charge = first.metadata.charge && { ...first.metadata.charge, amount: sum((r) => r.metadata?.charge?.amount) };
  return {
    ...first,
    buyer_email: payer,
    buyer_name: rows.map((r) => r.metadata?.paidBy || { name: r.buyer_name, email: r.buyer_email }).find((p) => p.email?.toLowerCase() === payer.toLowerCase())?.name || "",
    quantity: sum((r) => r.quantity),
    total: sum((r) => r.total),
    refunded_total: sum((r) => r.refunded_total),
    metadata: { ...first.metadata, ...(tax ? { tax } : {}), ...(charge ? { charge } : {}) },
  };
}

async function load(orderId) {
  const order = await paidOrder(orderId);
  if (!order) return null;
  const event = await getSaleEvent(order.event_id);
  const document = invoiceDocument(order, event, { organisation: await organisationName(order.project_id) });
  return { order, event, document };
}

// The order's invoice, issued now if it doesn't have one yet.
export async function issueInvoice(orderId) {
  const found = await load(orderId);
  if (!found) return null;
  if (!(Number(found.order.total) > 0)) return { error: "Nothing was paid for this order, so there's no invoice for it.", status: 409 };
  const { data, error } = await adminClient().rpc("issue_invoice", { p_order_id: found.order.id, p_prefix: found.event?.invoiceProfile?.prefix || "INV", p_document: { ...found.document, reference: orderReference(found.order.id, found.event?.orderSettings?.orderPrefix) } });
  if (error) throw new Error(`Issue invoice: ${error.message}`);
  const invoice = Array.isArray(data) ? data[0] : data;
  return invoice ? { ...found, invoice } : null;
}

// What the public link shows: the invoice as issued, with refunds as they stand today.
export async function invoiceByToken(token) {
  const sb = adminClient();
  const { data: invoice, error } = await sb.from("order_invoices").select("*").eq("token", token).maybeSingle();
  if (error) throw new Error(`Load invoice: ${error.message}`);
  if (!invoice) return null;
  const order = await paidOrder(invoice.order_id);
  return { invoice, refunded: Number(order?.refunded_total) || 0, reference: invoice.document?.reference || orderReference(invoice.order_id) };
}

// Under /api/checkout because the suite's sign-in gate leaves that path open to buyers.
export const invoiceUrl = (base, invoice) => `${base}/api/checkout/invoice/${invoice.token}`;

// Emails a receipt, or an invoice when `invoice` is set. `once` marks the automatic send, which a retry must not repeat.
export async function emailReceipt(orderId, { invoice = false, base = "", once = false } = {}) {
  const found = invoice ? await issueInvoice(orderId) : await load(orderId);
  if (!found) return { error: "Order not found.", status: 404 };
  if (found.error) return found;
  const { order, event, document } = found;
  if (!order.buyer_email) return { error: "This order has no email address.", status: 409 };
  const doc = found.invoice?.document || document;
  const reference = orderReference(order.id, event?.orderSettings?.orderPrefix);
  const number = found.invoice ? invoiceNumber(found.invoice) : "";
  const name = event?.name || "your event";
  const res = await sendSuiteEmail({
    template: number ? "events.invoice" : "events.receipt",
    to: order.buyer_email,
    subject: number ? `Invoice ${number} for ${name}` : `Your receipt for ${name}`,
    html: emailShell({
      eyebrow: `${doc.seller.name} · ${number ? `Invoice ${number}` : "Receipt"}`,
      heading: number ? `Invoice ${number}` : `Your receipt for ${name}`,
      body: paragraph(escapeHtml(`Order ${reference} for ${name}.`)) + `<div style="color:#111827;margin:0 0 16px">${invoiceTable(doc, { refunded: Number(order.refunded_total) || 0 })}</div>`,
      cta: found.invoice && base ? { url: invoiceUrl(base, found.invoice), label: "Open or print the invoice" } : null,
      footer: doc.footer || `Sent by Geiger Events on behalf of ${doc.seller.name}.`,
    }),
    ...(once ? { idempotencyKey: `invoice:${order.id}` } : {}),
  });
  if (!res?.ok) return { error: "The email couldn't be sent. Try again.", status: 502 };
  return { to: order.buyer_email, number, invoiceUrl: found.invoice && base ? invoiceUrl(base, found.invoice) : "" };
}

// After a paid order, for events whose invoice profile says Automatic. Never throws: the order stands either way.
export async function sendAutomaticInvoice(orderId, eventId, base) {
  try {
    const event = await getSaleEvent(eventId);
    if (event?.invoiceProfile?.generation !== "auto") return;
    const res = await emailReceipt(orderId, { invoice: true, base, once: true });
    if (res.error) console.error("[invoices.auto]", orderId, res.error);
  } catch (error) {
    console.error("[invoices.auto]", orderId, error);
  }
}
