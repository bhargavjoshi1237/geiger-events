import { parseBadgeList } from "../smart_badges/import.js";
import { normalizeBadgeUid } from "../smart_badges/uid.js";

// Checks a file of chip IDs against an event's guests and the wristbands already bound. Pure: it says what would change, the screen does it.

const low = (value) => String(value || "").trim().toLowerCase();
const holderOf = (person) => ({ registrationId: person.source === "registration" ? person.id : null, orderId: person.source === "order" ? person.id : null });
export const heldBy = (credential, person) => {
  const { registrationId, orderId } = holderOf(person);
  return credential.active !== false && (credential.registrationId || null) === registrationId && (credential.orderId || null) === orderId;
};

function group(people, keyOf) {
  const map = new Map();
  for (const person of people) {
    const key = keyOf(person);
    if (key) map.set(key, [...(map.get(key) || []), person]);
  }
  return map;
}

// The guest a line means, or why it can't be told. A ticket code settles it; an email or a name only when it fits one guest or ticket.
function guestFor(row, by) {
  if (row.code) {
    const found = by.code.get(row.code);
    if (!found) return { reason: `No guest has the ticket code ${row.code}` };
    if (row.email && !found.some((p) => low(p.email) === row.email)) return { reason: "The email isn't the one on this ticket" };
    return { found };
  }
  if (!row.email && !row.name) return { reason: "No ticket code, email or name on this line" };
  const found = row.email ? by.email.get(row.email) : by.name.get(low(row.name));
  if (!found) return { reason: row.email ? `No guest has the email ${row.email}` : `No guest is called ${row.name}` };
  if (new Set(found.map((p) => p.id)).size > 1) return { reason: "More than one guest fits. Add their ticket code" };
  return { found };
}

// people: the event's pass roster. credentials: the wristbands already bound.
// → { rows, blank, same, ready: [{ line, uid, person, movedFrom }], problems: [{ line, uid, reason }] } or { error }.
export function checkBadgeFile(text, people, credentials) {
  const rows = parseBadgeList(text);
  if (!rows.length) return { error: "This file has no lines." };
  if (!rows.some((r) => r.uid)) return { error: "This file has no chip IDs. Put them in a column called nfc_uid." };
  const guests = (people || []).filter((p) => p.source === "registration" || p.source === "order");
  const by = { code: group(guests, (p) => p.code), email: group(guests, (p) => low(p.email)), name: group(guests, (p) => low(p.name)) };
  const bound = new Map((credentials || []).map((c) => [normalizeBadgeUid(c.nfcUid), c]));
  const seen = new Map();
  const given = new Set();
  const out = { rows: rows.length, blank: 0, same: 0, ready: [], problems: [] };
  for (const row of rows) {
    const refuse = (reason) => out.problems.push({ line: row.line, uid: row.uid, reason });
    // A guest who has no wristband yet.
    if (!row.uid) {
      out.blank += 1;
      continue;
    }
    if (seen.has(row.uid)) {
      refuse(`The same chip is on line ${seen.get(row.uid)}`);
      continue;
    }
    seen.set(row.uid, row.line);
    const { found, reason } = guestFor(row, by);
    if (reason) {
      refuse(reason);
      continue;
    }
    // A ticket for several people takes one wristband each: the person named on the line, or else the next one.
    const free = found.filter((p) => !given.has(p.key));
    if (!free.length) {
      refuse(found.length === 1 ? "This guest already has a wristband in this file" : `This ticket is for ${found.length} people and already has ${found.length} wristbands in this file`);
      continue;
    }
    const person = free.find((p) => row.name && low(p.name) === low(row.name)) || free[0];
    given.add(person.key);
    const now = bound.get(row.uid);
    if (now && heldBy(now, person)) out.same += 1;
    else out.ready.push({ line: row.line, uid: now?.nfcUid || row.uid, person, movedFrom: now?.active !== false && (now?.registrationId || now?.orderId) ? now.label || "another guest" : "" });
  }
  return out;
}

// What bindCredential needs for one guest from the roster.
export const bindingFor = (person) => ({ ...holderOf(person), attendeeKey: person.key, label: person.name || "" });
