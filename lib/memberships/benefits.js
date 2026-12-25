import { earliestExpiry, entitlementExpiry, matchesEvent, normalizeEntitlements } from "./entitlements.js";

// What a member's plans give them at one event's checkout. Pure.

// The perks checkout applies by itself; the plan's other perks are shown to members and arranged by the organiser.
export const APPLIED_PERKS = ["early_access", "free_addons"];

export function isCurrent(member, now = new Date()) {
  if (!member || (member.status || "Active") !== "Active") return false;
  if (member.startedAt && new Date(member.startedAt) > now) return false;
  return !member.expiresAt || new Date(member.expiresAt) > now;
}

const percentOf = (value) => Math.max(0, Math.min(100, Number(value) || 0));

// The plan's own discount counts when it covers every event or this event opted in.
function planOffer(event, plan) {
  const attached = Array.isArray(event?.attached?.membership) ? event.attached.membership.map(String) : [];
  const on = plan.config?.applyToAllEvents || attached.includes(String(plan.id));
  return on ? { percent: percentOf(plan.config?.discountPercent), perks: [], headStartHours: 0 } : null;
}

// The plan's "Event perks & discounts", for the events it targets, for as long as it lasts, up to its uses per event.
function perkOffer(event, member, now, usesOf) {
  const e = normalizeEntitlements(member.plan.config).discount;
  if (e.mode === "none" || (e.mode === "selected" && !matchesEvent(e, event))) return null;
  const until = earliestExpiry(entitlementExpiry(member.startedAt, e.duration), member.expiresAt);
  if (until && new Date(until) <= now) return null;
  const { percent, perks, earlyAccessHours, maxUses } = e.options;
  if (maxUses > 0 && usesOf(member.plan.id) >= maxUses) return null;
  return { percent: percentOf(percent), perks, headStartHours: perks.includes("early_access") ? Math.max(0, Number(earlyAccessHours) || 0) : 0 };
}

// `memberships` is [{ status, startedAt, expiresAt, plan: { id, name, config } }]; `uses` counts this member's orders at the event by plan id.
// Null when none of them is current. Discounts don't add up: the best plan is the one applied.
export function memberBenefits(event, memberships, { now = new Date(), uses = {} } = {}) {
  const current = (memberships || []).filter((m) => m?.plan && isCurrent(m, now));
  if (!current.length) return null;
  const out = { planId: null, planName: current[0].plan.name || "Membership", percent: 0, headStartHours: 0, freeAddons: false };
  for (const member of current) {
    const offers = [planOffer(event, member.plan), perkOffer(event, member, now, (id) => Number(uses[id]) || 0)].filter(Boolean);
    for (const offer of offers) {
      if (offer.percent > out.percent) Object.assign(out, { percent: offer.percent, planId: member.plan.id, planName: member.plan.name || "Membership" });
      out.headStartHours = Math.max(out.headStartHours, offer.headStartHours);
      if (offer.perks.includes("free_addons")) {
        out.freeAddons = true;
        out.planId ??= member.plan.id;
      }
    }
  }
  return out;
}
