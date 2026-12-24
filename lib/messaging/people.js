// Who gets a message and who is left out, with the reason. Pure.

export const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export const cleanEmail = (value) => {
  const email = String(value || "").trim().toLowerCase();
  return EMAIL.test(email) && email.length <= 254 ? email : "";
};

// "+44 7700 900123" -> "+447700900123". A local number needs the project's own country code.
export function cleanPhone(value, countryCode = "") {
  const raw = String(value || "").trim().replace(/^whatsapp:/i, "");
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith("+")) {
    const code = String(countryCode || "").replace(/\D/g, "");
    if (!code || !digits) return "";
    digits = `+${code}${digits.replace(/^0+/, "")}`;
  }
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : "";
}

export const addressFor = (person, channel, { countryCode = "" } = {}) =>
  channel === "sms" || channel === "whatsapp" ? cleanPhone(person.phone, countryCode) : cleanEmail(person.email);

export const SKIP_REASONS = {
  blocked: "On your blocklist",
  no_email: "No valid email address",
  no_phone: "No valid phone number",
  no_consent: "Hasn't agreed to marketing on this channel",
  unsubscribed: "Unsubscribed",
  stopped: "Replied STOP",
  bounced: "Their address bounced before",
  complained: "Marked an earlier message as spam",
  added_by_team: "Added to the do-not-contact list by your team",
  already_going: "Already going",
  no_device: "Hasn't turned on notifications",
  cancelled: "Stopped before it was sent",
  too_late: "Its moment had passed",
  event_over: "The event had already started",
  event_cancelled: "The event was cancelled or taken down",
  empty: "Nothing to say to this person",
};
export const reasonLabel = (reason) => SKIP_REASONS[reason] || reason || "Unknown reason";

// One entry per person: { person, address, skip }. Anyone blocked on one of their contact cards is blocked on all of them.
export function pickRecipients(people, { channel = "email", consentOnly = true, optouts = new Map(), alreadyGoing = new Set(), countryCode = "" } = {}) {
  const isText = channel === "sms" || channel === "whatsapp";
  // Nobody is texted without a recorded yes, whatever the campaign says.
  const needsConsent = isText || (consentOnly && channel === "email");
  const byAddress = new Map();
  const without = [];
  for (const person of people || []) {
    const address = addressFor(person, channel, { countryCode });
    if (!address) {
      without.push({ person, address: "", skip: person.blocked ? "blocked" : isText ? "no_phone" : "no_email" });
      continue;
    }
    const seen = byAddress.get(address);
    if (seen) {
      seen.blocked ||= Boolean(person.blocked);
      seen.consent ||= Boolean(isText ? person.consentSms : person.consentEmail);
      seen.going ||= alreadyGoing.has(cleanEmail(person.email));
      if (!seen.person.name && person.name) seen.person = person;
    } else {
      byAddress.set(address, {
        person,
        blocked: Boolean(person.blocked),
        consent: Boolean(isText ? person.consentSms : person.consentEmail),
        going: alreadyGoing.has(cleanEmail(person.email)),
      });
    }
  }
  const picked = [...byAddress].map(([address, entry]) => ({
    person: entry.person,
    address,
    skip: entry.blocked ? "blocked" : optouts.get(address) || (needsConsent && !entry.consent ? "no_consent" : entry.going ? "already_going" : ""),
  }));
  return [...picked, ...without];
}

export function countPicked(picked) {
  const reasons = {};
  let willGet = 0;
  for (const p of picked) {
    if (p.skip) reasons[p.skip] = (reasons[p.skip] || 0) + 1;
    else willGet += 1;
  }
  return { total: picked.length, willGet, skipped: picked.length - willGet, reasons };
}

const GUEST_GROUPS = {
  going: ["Confirmed", "Checked-in"],
  checked_in: ["Checked-in"],
  not_arrived: ["Confirmed"],
  pending: ["Pending"],
  waitlist: ["Waitlisted"],
  everyone: ["Confirmed", "Checked-in", "Pending", "Waitlisted"],
};
export const GUEST_GROUP_OPTIONS = [
  { value: "going", label: "Everyone going" },
  { value: "checked_in", label: "Checked in" },
  { value: "not_arrived", label: "Going but not checked in" },
  { value: "pending", label: "Waiting for approval" },
  { value: "waitlist", label: "On the waitlist" },
  { value: "everyone", label: "Everyone who registered" },
];

// Guests of one event whose registration is in the chosen group. `guests` as lib/supabase/contacts.js listGuests returns them.
export function guestsOfEvent(guests, eventId, group = "going") {
  const wanted = GUEST_GROUPS[group] || GUEST_GROUPS.going;
  return (guests || [])
    .filter((g) => (g.events || []).some((e) => e.eventId === eventId && wanted.includes(e.status)))
    .map(personFromGuest);
}

export const personFromGuest = (g) => ({
  contactId: g.contactId || null,
  name: g.name || "",
  email: g.email || "",
  phone: g.phone || "",
  tags: g.tags || [],
  blocked: Boolean(g.contact?.blocked),
  consentEmail: Boolean(g.contact?.consentEmail),
  consentSms: Boolean(g.contact?.consentSms),
});

export const personFromContact = (c) => ({
  contactId: c.id,
  name: c.name || "",
  email: c.email || "",
  phone: c.phone || "",
  tags: c.tags || [],
  blocked: Boolean(c.blocked),
  consentEmail: Boolean(c.consentEmail),
  consentSms: Boolean(c.consentSms),
});

// Following an organiser is asking for their news.
export const personFromFollower = (f) => ({ contactId: null, name: f.name || "", email: f.email || "", phone: "", tags: [], blocked: false, consentEmail: true, consentSms: false });
