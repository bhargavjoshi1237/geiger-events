// Lookups, section defaults, and formatters for the Tickets area.
// Config only — never row data.

import { defaultEntitlements } from "@/lib/memberships/entitlements";
import { moneyText } from "@/lib/orders/money";

// --- Formatters --------------------------------------------------------------

// currency(amount, code): "$20", "€2,015.30". US dollars when no code is given.
export { moneyText as currency } from "@/lib/orders/money";

export const formatDate = (iso) => {
  if (!iso) return "No date";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

// --- Ticket Type record config (ticketing_records.config, module ticket_type)

// A ticket TYPE is a reusable RULE SET (not purchasable). Identity fields
// (name/price/qty/description) live on the event's ticket, not here. Returned by
// a function (not a shared literal) so nested objects aren't shared across records.
export const defaultTicketConfig = () => ({
  minPerOrder: 1,
  maxPerOrder: 0, // 0 = no max
  refund: { refundable: false, cutoffDays: 7, feeHandling: "absorb" },
  sales: { mode: "always", startAt: "", endAt: "" }, // always | window
  visibility: "public", // public | hidden | scheduled
  onSaleAt: "", // scheduled on-sale datetime (visibility === "scheduled")
  accessCode: { enabled: false, code: "" },
  questionIds: [], // ordered events.ticket_questions ids asked per attendee
});

export const VISIBILITY_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "hidden", label: "Hidden" },
  { value: "scheduled", label: "Scheduled" },
];

// Response types for ticket-based questions (events.ticket_questions.type). The
// public checkout renders each: text/number/email -> Input, textarea -> Textarea,
// select -> dropdown, checkbox -> Checkbox.
export const QUESTION_TYPE_OPTIONS = [
  { value: "text", label: "Short text" },
  { value: "textarea", label: "Paragraph" },
  { value: "number", label: "Number" },
  { value: "email", label: "Email" },
  { value: "select", label: "Dropdown" },
  { value: "checkbox", label: "Checkbox" },
];

// --- Ticket Tiers (module "tier") --------------------------------------------

// A reusable level (General, VIP, Platinum) events group their tickets into.
export const defaultTierConfig = () => ({
  rank: 1, // display order; lower shows first
  color: "slate", // accent token (see TIER_COLOR_OPTIONS)
  description: "", // what this tier includes
});

// Accent options for a tier badge — semantic tailwind utilities, never hex.
export const TIER_COLOR_OPTIONS = [
  { value: "slate", label: "Slate", dotClass: "bg-slate-400" },
  { value: "emerald", label: "Emerald", dotClass: "bg-emerald-400" },
  { value: "amber", label: "Amber", dotClass: "bg-amber-400" },
  { value: "violet", label: "Violet", dotClass: "bg-violet-400" },
  { value: "rose", label: "Rose", dotClass: "bg-rose-400" },
];

// --- Bundles (module "bundle") -----------------------------------------------

// Several ticket types sold together. `items` reference ticket_type record ids.
export const defaultBundleConfig = () => ({
  items: [], // [{ ticketTypeId, qty }]
  pricingMode: "fixed", // fixed = one bundle price; sum = total of the items
  price: 0, // used when pricingMode === "fixed"
  description: "",
});

// --- Multi-currency (module "currency") --------------------------------------

// One accepted currency, surfaced at the Stripe payment stage.
export const defaultCurrencyConfig = () => ({
  code: "EUR",
  rate: 1, // how much of it one unit of the project's currency buys
});

export const CURRENCY_PRESETS = [
  { code: "USD", name: "US dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British pound" },
  { code: "CAD", name: "Canadian dollar" },
  { code: "AUD", name: "Australian dollar" },
  { code: "NZD", name: "New Zealand dollar" },
  { code: "CHF", name: "Swiss franc" },
  { code: "SEK", name: "Swedish krona" },
  { code: "NOK", name: "Norwegian krone" },
  { code: "DKK", name: "Danish krone" },
  { code: "PLN", name: "Polish zloty" },
  { code: "SGD", name: "Singapore dollar" },
  { code: "HKD", name: "Hong Kong dollar" },
  { code: "JPY", name: "Japanese yen" },
  { code: "INR", name: "Indian rupee" },
  { code: "AED", name: "UAE dirham" },
  { code: "ZAR", name: "South African rand" },
  { code: "MXN", name: "Mexican peso" },
  { code: "BRL", name: "Brazilian real" },
];

// --- Anti-scalping & Resale (module "resale_rule") ---------------------------

// A reusable rule an event opts into to curb scalping and resale.
export const defaultResaleRuleConfig = () => ({
  nameLockRequired: false, // ticket bound to the buyer's name
  transferPolicy: "off", // off | organizer-approval | open
  maxResalePrice: "none", // none | face (cap resale at face value)
  identityCheck: false, // verify ID matches the ticket at entry
  maxPerBuyer: 0, // 0 = no cap
});

export const TRANSFER_POLICY_OPTIONS = [
  { value: "off", label: "No transfers" },
  { value: "organizer-approval", label: "Organizer approval" },
  { value: "open", label: "Open transfers" },
];

// --- Dynamic Pricing (module "pricing_rule") --------------------------------
// One reusable rule per row, in four kinds. `demand`, `time` and `quantity`
// MOVE the ticket price (each carries its own trigger + adjustment +
// guardrails); `resale` caps what a buyer may resell a ticket for — the same
// ground Anti-scalping & Resale covers, kept so rules already attached to
// events keep reading. The `demand` and `resale` key names are unchanged from
// the original screen for that reason.

export const PRICING_DIRECTION_OPTIONS = [
  { value: "increase", label: "Raise price" },
  { value: "decrease", label: "Lower price" },
];

export const PRICING_ADJUSTMENT_OPTIONS = [
  { value: "percent", label: "Percent of price" },
  { value: "flat", label: "Flat amount" },
];

// When a time rule arms itself: relative to the event, or on a fixed date.
export const TIME_TRIGGER_OPTIONS = [
  { value: "days_before", label: "Days before the event" },
  { value: "on_date", label: "On a fixed date" },
];

// Whether a quantity rule's adjustment lands on every ticket in the order or
// once against the order total.
export const QUANTITY_APPLY_OPTIONS = [
  { value: "ticket", label: "Per ticket" },
  { value: "order", label: "Once per order" },
];

// Badge labels for the event editor's "Rules in effect" list.
export const PRICING_RULE_KIND_LABELS = {
  demand: "Sell-through",
  time: "Date & time",
  quantity: "Quantity",
  resale: "Resale",
};

// Sell-through: "+10% once 75% of the allocation is sold".
export const defaultDemandRuleConfig = () => ({
  threshold: 75, // % of the allocation sold that arms the rule
  bump: 10, // % added to the price once armed
  floor: null, // lowest price this rule may produce; null = no floor
  ceiling: null, // highest price this rule may produce; null = no cap
});

// Date & time: "−15% in the final 14 days" or "+10% from 1 Aug 2026".
export const defaultTimeRuleConfig = () => ({
  trigger: "days_before", // days_before | on_date
  daysBefore: 14,
  at: "", // datetime the rule arms on (trigger === "on_date")
  direction: "decrease", // increase | decrease
  adjustment: "percent", // percent | flat
  value: 15,
  floor: null,
  ceiling: null,
});

// Quantity: "−$5 a ticket once a buyer takes 4 or more".
export const defaultQuantityRuleConfig = () => ({
  minQty: 4, // tickets in the order that arms the rule
  applyPer: "ticket", // ticket | order
  direction: "decrease",
  adjustment: "flat",
  value: 5,
  floor: null,
  ceiling: null,
});

// Resale cap (legacy kind — mirrors Anti-scalping & Resale's own config).
export const defaultPricingResaleRuleConfig = () => ({
  maxPricePercent: 100, // % of face value a resale may be listed at
  transferCap: 2, // times one ticket may change hands
});

const pricingSign = (direction) => (direction === "decrease" ? "−" : "+");

const pricingValue = (c, code) =>
  c.adjustment === "flat" ? moneyText(c.value ?? 0, code) : `${c.value ?? 0}%`;

// One line per kind, shared by the Tickets screen's table and the event
// editor's "Rules in effect" list so the two never drift apart.
export const pricingRuleSummary = (r, code) => {
  const c = r.config || {};
  const kind = r.kind || "demand";

  if (kind === "demand")
    return `+${c.bump ?? 10}% once ${c.threshold ?? 75}% sold`;

  if (kind === "time") {
    const when =
      c.trigger === "on_date"
        ? `from ${c.at ? formatDate(c.at) : "a date"}`
        : `in the final ${c.daysBefore ?? 14} days`;
    return `${pricingSign(c.direction)}${pricingValue(c, code)} ${when}`;
  }

  if (kind === "quantity") {
    const per = c.applyPer === "order" ? "per order" : "a ticket";
    return `${pricingSign(c.direction)}${pricingValue(c, code)} ${per} at ${c.minQty ?? 4}+ tickets`;
  }

  return "Does nothing: tickets can't be resold";
};

// --- Global settings (events.ticketing_settings, one row per project+module) --
// Each factory is the default config for a project-global Tickets feature. The
// screen shows these; individual events override the relevant keys from their
// edit page (stored in the event's own metadata bag).

// Early-bird Sales (module "earlybird").
export const defaultEarlybirdConfig = () => ({
  enabled: false,
  defaultPercent: 15,
  defaultCutoffDays: 14, // days before the event early-bird pricing ends
  stackable: false, // combine with coupons
  note: "",
});

// Batched Releases (module "release").
export const defaultReleaseConfig = () => ({
  enabled: false,
  defaultQty: 100, // tranche size suggested when an event splits a ticket
  defaultDelayDays: 0, // days after sell-out the next wave opens (0 = immediately)
  note: "",
});

// Donations (module "donation").
export const defaultDonationConfig = () => ({
  enabled: false,
  cause: "",
  suggestedAmounts: [5, 10, 25],
  allowCustom: true,
  minAmount: 1,
});

// Access-code Tickets (module "access_code").
export const defaultAccessCodeConfig = () => ({
  promptText: "Have an access code?",
  caseSensitive: false,
});

// Reserved Seating (module "reserved_seating").
export const defaultReservedSeatingConfig = () => ({
  holdMinutes: 10, // how long a seat is held during checkout
});

// Refunds (module "refund").
export const defaultRefundConfig = () => ({
  enabled: true,
  windowDays: 7, // days before the event refunds close
  feeHandling: "absorb", // absorb | deduct processing fees
  autoApprove: false,
  policyText: "",
});

// Payment Plans (module "payment_plan").
export const defaultPaymentPlanConfig = () => ({
  enabled: false,
  installments: 3,
  depositPercent: 20, // taken up front
  cadence: "monthly", // weekly | biweekly | monthly
  lateFee: 0,
});

// Transfers (module "transfer").
export const defaultTransferConfig = () => ({
  enabled: false,
  feeType: "none", // none | flat | percent
  feeAmount: 0,
  deadlineDays: 2, // transfers close this many days before the event
  requireApproval: false,
});

// Group Purchasing (module "group_purchase").
export const defaultGroupPurchaseConfig = () => ({
  enabled: false,
  minSeats: 5,
  defaultDiscountPercent: 10,
  requireApproval: false,
});

// --- Discount coupon rules (ticketing_records, module "discount", kind "coupon")

// The engine lives in lib/events/discount_rules.js so the public checkout, the
// Stripe builder and the SQL resolver can all share it. Re-exported here so the
// Tickets area keeps a single place to look up config factories.
export {
  EMPTY_DISCOUNT_RULE,
  defaultCouponConfig,
  ruleConditionLabel,
  ruleValueLabel,
} from "@/lib/events/discount_rules";

// A coupon is scoped to tickets, never to the event as a whole: it only
// redeems against a ticket whose metadata.tickets[].discountIds lists its id.
export const APPLY_PER_OPTIONS = [
  { value: "order", label: "Once per order" },
  { value: "ticket", label: "Per ticket" },
];

export const DISCOUNT_RULE_PRESETS = [
  {
    label: "Buy 3 or more",
    rule: { label: "Buy 3+", minQty: 3, discountType: "percent", value: 15 },
  },
  {
    label: "Buy 5 or more",
    rule: { label: "Buy 5+", minQty: 5, discountType: "percent", value: 25 },
  },
  {
    label: "Last 7 days before the event",
    rule: { label: "Final week", discountType: "percent", value: 20 },
  },
  {
    label: "Big spender (10+)",
    rule: { label: "10+ tickets", minQty: 10, discountType: "percent", value: 30 },
  },
];

// Memberships (module "membership") — master enable + join settings.
export const defaultMembershipConfig = () => ({
  enabled: false,
  publicJoin: false, // let people join from the public page
  autoRenew: true,
  note: "",
});

export const CADENCE_OPTIONS = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Monthly" },
];

export const FEE_TYPE_OPTIONS = [
  { value: "none", label: "No fee" },
  { value: "flat", label: "Flat fee" },
  { value: "percent", label: "Percentage" },
];

// Status pill maps for the transactional lists (Refunds, Group Purchasing).
export const REFUND_STATUS_MAP = {
  Requested: { label: "Requested", dotClass: "bg-amber-400" },
  Approved: { label: "Approved", dotClass: "bg-emerald-400" },
  Denied: { label: "Denied", dotClass: "bg-red-400" },
  Refunded: { label: "Refunded", dotClass: "bg-sky-400" },
};

export const GROUP_STATUS_MAP = {
  Pending: { label: "Pending", dotClass: "bg-amber-400" },
  Confirmed: { label: "Confirmed", dotClass: "bg-emerald-400" },
  Cancelled: { label: "Cancelled", dotClass: "bg-red-400" },
};

export const MEMBER_STATUS_MAP = {
  Active: { label: "Active", dotClass: "bg-emerald-400" },
  Expired: { label: "Expired", dotClass: "bg-amber-400" },
  Cancelled: { label: "Cancelled", dotClass: "bg-red-400" },
};

// Membership plan record config (ticketing_records, module "membership").
// `entitlements` is what the plan actually hands members (scope + duration per
// attachable item type) — see lib/memberships/entitlements.js.
export const defaultMembershipPlanConfig = () => ({
  price: 0,
  billingPeriod: "yearly", // one-time | monthly | yearly
  benefits: [], // string perks
  discountPercent: 0, // member discount on tickets
  applyToAllEvents: false, // on = discount applies to every event; off = per-event opt-in
  description: "",
  posterUrl: "", // plan poster background shown on the portal card
  entitlements: defaultEntitlements(),
});

export const BILLING_PERIOD_OPTIONS = [
  { value: "one-time", label: "One-time" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];
