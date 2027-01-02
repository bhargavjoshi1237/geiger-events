import { moneyText } from "@/lib/orders/money";

export const money = moneyText;

export const formatDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const AFFILIATE_STATUS_MAP = {
  invited: { label: "Invited", dotClass: "bg-amber-400" },
  active: { label: "Active", dotClass: "bg-emerald-400" },
  suspended: { label: "Suspended", dotClass: "bg-red-400" },
};

export const PROGRAM_STATUS_MAP = {
  draft: { label: "Draft", dotClass: "bg-slate-400" },
  active: { label: "Active", dotClass: "bg-emerald-400" },
  paused: { label: "Paused", dotClass: "bg-amber-400" },
  ended: { label: "Ended", dotClass: "bg-slate-400" },
};

export const COMMISSION_STATE_MAP = {
  pending: { label: "Pending", dotClass: "bg-amber-400" },
  approved: { label: "Approved", dotClass: "bg-blue-400" },
  paid: { label: "Paid", dotClass: "bg-emerald-400" },
  reversed: { label: "Taken back", dotClass: "bg-red-400" },
};

export const PAYOUT_STATE_MAP = {
  draft: { label: "Draft", dotClass: "bg-slate-400" },
  sent: { label: "Sent", dotClass: "bg-emerald-400" },
  failed: { label: "Failed", dotClass: "bg-red-400" },
};

export const AFFILIATE_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "invited", label: "Invited" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

export const PROGRAM_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "draft", label: "Draft" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "ended", label: "Ended" },
];

export const COMMISSION_STATE_FILTER_OPTIONS = [
  { value: "all", label: "All states" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
  { value: "reversed", label: "Taken back" },
];

export const RATE_MODEL_OPTIONS = [
  { value: "percent", label: "Percent of ticket revenue" },
  { value: "flat_per_ticket", label: "Flat amount per ticket" },
  { value: "flat_per_order", label: "Flat amount per order" },
];

export const COMMISSION_BASE_OPTIONS = [
  { value: "tickets", label: "Tickets only" },
  { value: "tickets_addons", label: "Tickets + add-ons" },
];

export const DISCOUNT_HANDLING_OPTIONS = [
  { value: "post", label: "After the discount" },
  { value: "pre", label: "Before the discount" },
];

// Without a currency a flat rate stays a bare number, because a template doesn't belong to an event yet.
export function formatRate(model, value, code = "") {
  const n = Number(value || 0);
  const flat = code ? moneyText(n, code) : String(n);
  if (model === "percent") return `${n}%`;
  if (model === "flat_per_ticket") return `${flat} per ticket`;
  if (model === "flat_per_order") return `${flat} per order`;
  return "No rate";
}

export function slugify(value, fallback = "aff") {
  const out = String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return out || fallback;
}

export const REVERSAL_REASONS = { refunded: "The order was refunded", cancelled: "The order was cancelled", manual: "Turned down by hand" };
