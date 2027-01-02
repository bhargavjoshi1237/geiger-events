// Lookups, option lists, and formatters for the Orders area.
// Config only — never row data.

import { moneyText } from "@/lib/orders/money";

// --- Formatters --------------------------------------------------------------

// currency(amount, code), and totals(rows, pick) for rows that may be in several currencies.
export { moneyText as currency, moneyTotals as totals } from "@/lib/orders/money";

export const formatDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const formatDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

// A short, human order reference derived from the UUID (orders have no numeric
// column). Prefix is configurable in Order Settings; this is the fallback.
export const orderRef = (id, prefix = "ORD") =>
  id ? `${prefix}-${String(id).replace(/-/g, "").slice(0, 6).toUpperCase()}` : "—";

// --- Order display status (derived in lib/supabase/orders.js) -----------------

export const ORDER_STATUS_MAP = {
  Paid: { label: "Paid", variant: "success", dotClass: "bg-emerald-400" },
  "Partially refunded": {
    label: "Partially refunded",
    variant: "warning",
    dotClass: "bg-amber-400",
  },
  Refunded: { label: "Refunded", variant: "neutral", dotClass: "bg-zinc-400" },
  Cancelled: { label: "Cancelled", variant: "danger", dotClass: "bg-red-400" },
  Disputed: { label: "Disputed", variant: "warning", dotClass: "bg-orange-400" },
};

export const ORDER_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "Paid", label: "Paid" },
  { value: "Partially refunded", label: "Partially refunded" },
  { value: "Refunded", label: "Refunded" },
  { value: "Cancelled", label: "Cancelled" },
];

// Receipts only exist for non-cancelled orders, so Billing & Receipts gets the
// same list minus Cancelled rather than a filter option that can never match.
export const RECEIPT_STATUS_FILTER_OPTIONS = ORDER_STATUS_FILTER_OPTIONS.filter(
  (o) => o.value === "all" || o.value !== "Cancelled",
);

// --- Refunds -----------------------------------------------------------------

export const REFUND_STATUS_MAP = {
  Requested: { label: "Requested", variant: "warning", dotClass: "bg-amber-400" },
  Approved: { label: "Approved", variant: "info", dotClass: "bg-sky-400" },
  Denied: { label: "Denied", variant: "danger", dotClass: "bg-red-400" },
  Issued: { label: "Issued", variant: "success", dotClass: "bg-emerald-400" },
};

export const REFUND_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All refunds" },
  { value: "Requested", label: "Requested" },
  { value: "Approved", label: "Approved" },
  { value: "Denied", label: "Denied" },
  { value: "Issued", label: "Issued" },
];

export const REFUND_REASON_OPTIONS = [
  { value: "duplicate", label: "Duplicate" },
  { value: "requested_by_customer", label: "Requested by customer" },
  { value: "event_cancelled", label: "Event cancelled" },
  { value: "fraudulent", label: "Fraudulent" },
  { value: "other", label: "Other" },
];

export const REFUND_METHOD_OPTIONS = [
  { value: "original", label: "Original payment" },
  { value: "credit", label: "Store credit" },
  { value: "manual", label: "Manual / cash" },
];

export const reasonLabel = (code) =>
  REFUND_REASON_OPTIONS.find((r) => r.value === code)?.label || "Other";

export const methodLabel = (value) =>
  REFUND_METHOD_OPTIONS.find((m) => m.value === value)?.label || "Original payment";

// The toast after a refund; `stripe` is true when the money went back the way it was paid.
export const refundDone = (amount, { stripe }, code) =>
  stripe
    ? `${moneyText(amount, code)} refunded. Card refunds usually arrive in 5 to 10 business days, PayPal and Venmo sooner.`
    : `Refund of ${moneyText(amount, code)} recorded.`;

// --- Transactions ------------------------------------------------------------

export const TRANSACTION_TYPE_MAP = {
  Charge: { label: "Charge", variant: "success", dotClass: "bg-emerald-400" },
  Refund: { label: "Refund", variant: "danger", dotClass: "bg-red-400" },
};

export const TRANSACTION_TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All transactions" },
  { value: "Charge", label: "Charges" },
  { value: "Refund", label: "Refunds" },
];

// --- Disputes ----------------------------------------------------------------

export const DISPUTE_STATUS_MAP = {
  "Needs response": {
    label: "Needs response",
    variant: "warning",
    dotClass: "bg-amber-400",
  },
  "Under review": { label: "Under review", variant: "info", dotClass: "bg-sky-400" },
  Won: { label: "Won", variant: "success", dotClass: "bg-emerald-400" },
  Lost: { label: "Lost", variant: "danger", dotClass: "bg-red-400" },
};

export const DISPUTE_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All disputes" },
  { value: "Needs response", label: "Needs response" },
  { value: "Under review", label: "Under review" },
  { value: "Won", label: "Won" },
  { value: "Lost", label: "Lost" },
];

// --- Order timeline ----------------------------------------------------------

export const ORDER_EVENT_LABELS = {
  created: "Order placed",
  refund_requested: "Refund requested",
  refund_issued: "Refund issued",
  cancelled: "Order cancelled",
  restocked: "Tickets back on sale",
  receipt_sent: "Receipt sent",
  invoice_generated: "Invoice generated",
  transferred: "Ticket transferred",
  seats_changed: "Seats changed",
  code_replaced: "Ticket code replaced",
  installment_paid: "Plan payment received",
  installment_failed: "Plan payment refused",
  note: "Note",
  edited: "Order edited",
  status_change: "Status changed",
  disputed: "Dispute opened",
};

// --- Order Settings defaults (ticketing_settings, module "orders") -----------

export const defaultOrderSettingsConfig = () => ({
  orderPrefix: "ORD",
  refundReasonCodes: REFUND_REASON_OPTIONS.map((r) => r.value),
  refundMethods: REFUND_METHOD_OPTIONS.map((m) => m.value),
  receiptFooter: "Thanks for your order! Reply to this email if you need a hand.",
});
