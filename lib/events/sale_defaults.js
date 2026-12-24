import { eventStartsAt } from "./event_moment.js";
import { currentPrice } from "./dynamic_pricing.js";
import { taxFor } from "./tax.js";

// Puts the project's ticket settings on an event: what the event decided itself wins, and the project fills in the rest.
// `defaults` comes from events.sale_defaults. The public copy has no codes in it; only the server's copy does. Pure.

const DAY = 86_400_000;
const list = (value) => (Array.isArray(value) ? value : []);
const bag = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const own = (rules, key) => typeof rules[key] === "boolean";
// The project's terms, switched on or off by the event when it decided for itself.
const switched = (setting, rules, key) => (own(rules, key) ? { ...bag(setting), enabled: rules[key] } : bag(setting));

function withEarlybird(event, setting, rules) {
  if (own(rules, "earlybird")) {
    if (!rules.earlybird || !setting.enabled || bag(event.earlybird).stackable != null) return {};
    return { earlybird: { ...bag(event.earlybird), stackable: Boolean(setting.stackable) } };
  }
  if (!setting.enabled) return {};
  const start = eventStartsAt(event);
  // Without a date there is no cutoff to work out, so the offer waits until the event has one.
  if (!start) return {};
  rules.earlybird = true;
  return {
    earlybird: {
      mode: "percent",
      percent: Number(setting.defaultPercent) || 0,
      startAt: "",
      endAt: new Date(start.getTime() - (Number(setting.defaultCutoffDays) || 0) * DAY).toISOString(),
      stackable: Boolean(setting.stackable),
    },
  };
}

function withDonation(event, setting, rules) {
  if (own(rules, "donation")) return {};
  if (!setting.enabled) return {};
  rules.donation = true;
  const { enabled: _enabled, ...config } = setting;
  return { donation: { ...config, ...bag(event.donation) } };
}

function withGroups(event, setting, rules) {
  if (own(rules, "groupPurchase")) return {};
  if (!setting.enabled) return {};
  rules.groupPurchase = true;
  return {
    groupPurchase: {
      minSeats: Number(setting.minSeats) || 1,
      discountPercent: Number(setting.defaultDiscountPercent) || 0,
      requireApproval: Boolean(setting.requireApproval),
      ...bag(event.groupPurchase),
    },
  };
}

// A project bundle lists ticket types; it sells on an event that has a ticket of every one of them.
function projectBundles(event, records) {
  const tickets = list(event.tickets);
  return records.flatMap((record) => {
    const c = bag(record.config);
    const items = list(c.items)
      .filter((item) => item?.ticketTypeId)
      .map((item) => ({
        ticketId: tickets.find((t) => String(t.ticketTypeId || "") === String(item.ticketTypeId))?.id,
        qty: Math.max(1, Number(item.qty) || 1),
      }));
    if (!items.length || items.some((item) => item.ticketId == null)) return [];
    return [{
      id: `project-${record.id}`,
      name: record.name || "Bundle",
      description: c.description || "",
      enabled: true,
      pricingMode: c.pricingMode === "sum" ? "sum" : "fixed",
      price: Number(c.price) || 0,
      items: items.map((item) => ({ ...item, ticketId: String(item.ticketId) })),
    }];
  });
}

function withBundles(event, records, rules) {
  if (rules.bundles === false) return {};
  const extra = projectBundles(event, records);
  if (!extra.length) return {};
  const mine = rules.bundles ? list(event.bundles) : [];
  rules.bundles = true;
  return { bundles: [...mine, ...extra] };
}

// A ticket type can hide its tickets behind a code of its own, whatever the event's own list of codes says.
function withTypeCodes(event, types, setting, rules) {
  const gated = [];
  const codes = [];
  for (const ticket of list(event.tickets)) {
    const access = bag(types.get(String(ticket.ticketTypeId || ""))?.config.accessCode);
    if (!access.enabled || !(access.hasCode || String(access.code || "").trim())) continue;
    gated.push(String(ticket.id));
    if (access.code) codes.push({ id: `type-${ticket.id}`, code: String(access.code).trim(), label: "", ticketIds: [String(ticket.id)] });
  }
  const accessCodeSettings = { promptText: setting.promptText || "", caseSensitive: Boolean(setting.caseSensitive) };
  if (!gated.length) return { accessCodeSettings };
  // The event's own codes only count while its own switch is on.
  const mine = rules.accessCode ? event : {};
  rules.accessCode = true;
  return {
    accessCodeSettings,
    accessCodes: [...list(mine.accessCodes), ...codes],
    gatedTicketIds: [...new Set([...list(mine.gatedTicketIds).map(String), ...gated])],
  };
}

const TYPE_RULES = ["refund", "sales", "visibility", "onSaleAt", "minPerOrder", "maxPerOrder"];

function withTypeRules(ticket, types) {
  const type = types.get(String(ticket.ticketTypeId || ""));
  if (!type || (ticket.rules && Object.keys(ticket.rules).length)) return ticket;
  const rules = Object.fromEntries(TYPE_RULES.filter((key) => type.config[key] != null).map((key) => [key, type.config[key]]));
  return { ...ticket, rules, questionIds: ticket.questionIds || list(type.config.questionIds) };
}

export function applySaleDefaults(event, defaults, { now = new Date() } = {}) {
  if (!event || !defaults) return event;
  const settings = bag(defaults.settings);
  const records = bag(defaults.records);
  const rules = { ...bag(event.ticketRules) };
  const types = new Map(list(records.ticket_type).map((r) => [String(r.id), { ...r, config: bag(r.config) }]));

  const out = {
    ...event,
    ...withEarlybird(event, bag(settings.earlybird), rules),
    ...withDonation(event, bag(settings.donation), rules),
    ...withGroups(event, bag(settings.group_purchase), rules),
    ...withBundles(event, list(records.bundle), rules),
    ...withTypeCodes(event, types, bag(settings.access_code), rules),
    ticketRules: rules,
    pricingRules: list(records.pricing_rule).map((r) => ({ id: r.id, kind: r.kind || "demand", name: r.name || "", config: bag(r.config) })),
    tax: taxFor(settings.tax, Array.isArray(settings.tax?.rateIds) ? settings.tax.rateIds : null),
    paymentPlan: switched(settings.payment_plan, rules, "paymentPlan"),
    transferSettings: switched(settings.transfer, rules, "transfer"),
    refundSettings: bag(settings.refund),
    orderPolicy: list(records.order_policy)[0]?.config || null,
    resaleRule: list(records.resale_rule)[0]?.config || null,
    invoiceProfile: list(records.invoice_profile)[0]?.config || null,
    orderSettings: bag(settings.orders),
    currencies: list(records.currency).map((r) => bag(r.config)),
    addonsLeft: bag(defaults.addonsLeft),
  };
  const holdMinutes = Number(bag(settings.reserved_seating).holdMinutes);
  if (event.seating?.seatMapId && !Number(event.seating.holdMinutes) && holdMinutes > 0) out.seating = { ...event.seating, holdMinutes };
  // Switching Packages off for the project takes the page and its checkout down; what was written is kept.
  if (defaults.packagesOn === false && event.packagesPage?.enabled) out.packagesPage = { ...event.packagesPage, enabled: false };
  if (!event.payments?.currency && settings.currency?.base) {
    out.payments = { ...bag(event.payments), currency: String(settings.currency.base).toLowerCase() };
  }
  if (Array.isArray(event.tickets)) {
    out.tickets = event.tickets.map((ticket) => {
      const ruled = withTypeRules(ticket, types);
      const price = currentPrice(out, ruled, now);
      return price === (Number(ruled.price) || 0) ? ruled : { ...ruled, basePrice: Number(ruled.price) || 0, price };
    });
  }
  return out;
}
