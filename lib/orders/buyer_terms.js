import { eventStartsAt } from "../events/event_moment.js";

// What a buyer may do with an order themselves: get a refund, hand it on, or change the name. Pure.
// `event` is the event with the project's settings on it (getSaleEvent). An attached order policy wins over a ticket type, and that wins over the project.

const DAY = 86_400_000;
const no = (reason) => ({ allowed: false, reason });
const days = (value) => Math.max(0, Number(value) || 0);

const isClosed = (order) =>
  Boolean(order.cancelled_at) || ["cancelled", "refunded"].includes(order.status) || (Number(order.total) > 0 && Number(order.refunded_total) >= Number(order.total));

// Who paid for an order: a group's organiser, the first holder of a transferred ticket, or the buyer. Invoices are theirs.
export const payerOf = (order) => order.metadata?.group?.organizer || order.metadata?.paidBy?.email || order.buyer_email || "";

const tooLate = (event, windowDays, now) => {
  const start = eventStartsAt(event);
  return Boolean(start) && now.getTime() > start.getTime() - days(windowDays) * DAY;
};

function orderTicketIds(order) {
  const meta = order.metadata || {};
  const items = Array.isArray(meta.lines) ? meta.lines : Array.isArray(meta.bundle?.items) ? meta.bundle.items : [];
  return items.length ? items.map((i) => String(i.ticketId)) : meta.tierId ? [String(meta.tierId)] : [];
}

// The refund rules of the tickets in the order; the strictest one counts.
function ticketRefundRule(event, order) {
  const ids = orderTicketIds(order);
  const rules = (event.tickets || []).filter((t) => ids.includes(String(t.id))).map((t) => t.rules?.refund).filter(Boolean);
  if (!rules.length) return null;
  return {
    refundable: rules.every((r) => r.refundable),
    cutoffDays: Math.max(...rules.map((r) => days(r.cutoffDays ?? 7))),
    feeHandling: rules.some((r) => r.feeHandling === "deduct") ? "deduct" : "absorb",
  };
}

// `amount` is what the buyer may ask for, in the main unit. `auto` sends it back without anyone looking.
export function refundTerms(event, order, { fee = null, now = new Date() } = {}) {
  if (isClosed(order)) return no("This order can't be refunded.");
  // On a payment plan only what has been paid so far can go back.
  const left = Math.round((Number(order.paid_total ?? order.total) - Number(order.refunded_total || 0)) * 100) / 100;
  if (!(left > 0)) return no("Nothing was paid for this order, so there's nothing to refund.");
  const project = event.refundSettings || {};
  const policy = event.orderPolicy;
  const ticket = ticketRefundRule(event, order);
  const refused = "Refunds aren't available for this event.";

  let windowDays = project.windowDays ?? 0;
  let auto = Boolean(project.autoApprove);
  let feeHandling = project.feeHandling || "absorb";
  if (policy) {
    if (policy.selfService === false) return no("Please contact the organiser about this order.");
    if (policy.refundPolicy === "none") return no(refused);
    windowDays = policy.refundWindowDays ?? windowDays;
    // "Partial" leaves the amount to the organiser, so someone always looks.
    auto = policy.refundApproval === "auto" && policy.refundPolicy === "full";
  } else if (ticket) {
    if (!ticket.refundable) return no("This ticket isn't refundable.");
    ({ cutoffDays: windowDays, feeHandling } = ticket);
  } else if (project.enabled === false) {
    return no(refused);
  }
  if (tooLate(event, windowDays, now)) {
    return no(days(windowDays) > 0 ? `Refunds closed ${days(windowDays)} ${days(windowDays) === 1 ? "day" : "days"} before the event.` : "This event has started, so refunds are closed.");
  }
  // Without Stripe's real fee the amount can't be worked out, so the organiser decides. So they do for one event of a season ticket, which was cheaper because of the others.
  const deduct = feeHandling === "deduct";
  const amount = deduct && fee != null ? Math.max(0, Math.round((left - fee) * 100) / 100) : left;
  return { allowed: amount > 0, reason: amount > 0 ? "" : "The payment fees are as high as this order, so there's nothing to refund.", amount, auto: auto && !(deduct && fee == null) && !order.metadata?.season, keepsFee: deduct, policyText: project.policyText || "" };
}

function transferFee(settings, order) {
  const value = Math.max(0, Number(settings.feeAmount) || 0);
  if (settings.feeType === "flat") return Math.round(value * 100) / 100;
  if (settings.feeType === "percent") return Math.round(Number(order.total) * Math.min(100, value)) / 100;
  return 0;
}

export function transferTerms(event, order, { now = new Date() } = {}) {
  if (isClosed(order)) return no("This order is closed, so its tickets can't be transferred.");
  const settings = event.transferSettings || {};
  const { resaleRule: rule, orderPolicy: policy } = event;
  const refused = "Tickets for this event can't be transferred.";
  if (policy?.selfService === false) return no("Please contact the organiser about this order.");
  if (rule?.nameLockRequired) return no("Tickets for this event are tied to the buyer's name.");

  let approval = Boolean(settings.requireApproval);
  if (rule) {
    if (!["open", "organizer-approval"].includes(rule.transferPolicy)) return no(refused);
    approval = rule.transferPolicy === "organizer-approval";
  } else if (typeof event.ticketRules?.transfer !== "boolean" && policy) {
    if (!policy.allowTicketTransfer) return no(refused);
  } else if (!settings.enabled) {
    return no(refused);
  }
  if (tooLate(event, settings.deadlineDays, now)) return no("It's too close to the event to transfer tickets.");
  return { allowed: true, reason: "", approval, fee: transferFee(settings, order) };
}

// How long the new holder has to accept: a week, or until transfers close for the event if that's sooner.
export function offerEndsAt(event, { now = new Date() } = {}) {
  const week = now.getTime() + 7 * DAY;
  const start = eventStartsAt(event);
  return new Date(start ? Math.min(week, start.getTime() - days(event.transferSettings?.deadlineDays) * DAY) : week);
}

// The status both people are shown; an offer past its end counts as expired before the background job has marked it.
export const offerStatus = (row, now = new Date()) => (row.status === "Offered" && row.expires_at && new Date(row.expires_at) <= now ? "Expired" : row.status);

export function renameTerms(event, order) {
  if (isClosed(order)) return no("This order is closed.");
  if (event.resaleRule?.nameLockRequired) return no("Tickets for this event are tied to the buyer's name.");
  const policy = event.orderPolicy;
  if (!policy || policy.selfService === false || !policy.allowNameChange) return no("Please contact the organiser to change the name on this order.");
  return { allowed: true, reason: "" };
}
