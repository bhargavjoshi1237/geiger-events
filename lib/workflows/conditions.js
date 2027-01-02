// Whether a workflow goes on past an "Only continue if" step. Pure.
// facts = { tags, tickets, total, isMember, visits } where total is null when no order is involved and visits counts their earlier events.

const same = (v) => String(v ?? "").trim().toLowerCase();
const isVip = (facts) => (facts.tags || []).some((t) => same(t) === "vip") || (facts.tickets || []).some((t) => /\bvip\b/i.test(t));

const ATTRIBUTES = {
  "Is VIP": (f) => [isVip(f), "They aren't a VIP."],
  "Is returning": (f) => [f.visits > 0, "This is their first event with you."],
  "Is first-time": (f) => [!f.visits, "They've been to one of your events before."],
  "Is member": (f) => [Boolean(f.isMember), "They aren't a member."],
};

const COMPARE = { "greater than": (a, b) => a > b, "less than": (a, b) => a < b, "equal to": (a, b) => Math.abs(a - b) < 0.005 };

const answer = (met, why) => (met ? { met: true } : { met: false, why });

// { met: true } or { met: false, why } with a sentence for the run history.
export function checkCondition(step, facts = {}) {
  const c = step?.config || {};
  if (step?.type === "if.buyer_attribute") {
    const rule = ATTRIBUTES[c.attribute || "Is VIP"];
    return rule ? answer(...rule(facts)) : answer(false, `"${c.attribute}" isn't something we can check.`);
  }
  if (step?.type === "if.order_amount") {
    if (facts.total === null || facts.total === undefined) return answer(false, "There's no order to look at.");
    const amount = Number(c.amount);
    if (!Number.isFinite(amount) || String(c.amount ?? "").trim() === "") return answer(false, "No amount is set.");
    const operator = COMPARE[c.operator] ? c.operator : "greater than";
    return answer(COMPARE[operator](Number(facts.total), amount), `The order was ${Number(facts.total).toFixed(2)}, which isn't ${operator} ${amount}.`);
  }
  if (step?.type === "if.ticket_type") {
    const wanted = same(c.ticketType);
    if (!wanted) return answer(false, "No ticket type is set.");
    return answer((facts.tickets || []).some((t) => same(t).includes(wanted)), (facts.tickets || []).length ? `They have ${facts.tickets.join(", ")}.` : "They have no ticket.");
  }
  if (step?.type === "if.has_tag") {
    const wanted = same(c.tag);
    if (!wanted) return answer(false, "No tag is set.");
    return answer((facts.tags || []).some((t) => same(t) === wanted), `They don't have the tag "${String(c.tag).trim()}".`);
  }
  return answer(false, "This condition isn't available any more.");
}

const UNITS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
// A wait step in milliseconds, at most a year.
export const waitMs = (config) => Math.min(365 * UNITS.days, Math.max(0, Number(config?.amount) || 0) * (UNITS[config?.unit] || UNITS.hours));
