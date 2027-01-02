// What an event's RSVP options let a guest do. Pure: the page, the dialog and the server all read it; events.save_rsvp repeats it under a lock.

import { isFieldVisible, validateFields } from "../../forms/fields.js";
import { safeZone, wallToDate } from "../../meetings/time.js";

export const DEFAULT_RSVP = {
  enabled: true,
  allowMaybe: true,
  requireApproval: false,
  deadline: "",
  waitlist: true,
  blockWaitlistedRebook: false,
  allowGuests: false,
  maxGuests: 1,
  collectGuestNames: true,
  showGuestList: false,
  allowChanges: true,
  sendConfirmation: true,
};

export const RESPONSES = ["yes", "maybe", "no"];
const MAX_TEXT = 2000;

const list = (value) => (Array.isArray(value) ? value : []);
const text = (value, max = 200) => String(value ?? "").trim().slice(0, max);

export const rsvpSettings = (event) => ({ ...DEFAULT_RSVP, ...(event?.rsvp && typeof event.rsvp === "object" ? event.rsvp : {}) });

// People answer an invitation when the event has nothing to buy or choose; anything sold goes through checkout.
export function takesRsvp(event) {
  if (!event) return false;
  const sells = [event.tickets, event.bundles, event.offerings, event.purchasables, event.slots].some((items) => list(items).length > 0);
  return !sells && !event.donation?.enabled && !event.hasSales && !(event.revenue > 0) && !event.seating?.seatMapId && !event.expo?.hallMapId;
}

// The instant a day starts, or with `end` the instant it's over, where the event is.
export function dayEdge(day, timezone, end = false) {
  const date = String(day || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const shifted = end ? new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : date;
  return wallToDate(shifted, 0, safeZone(timezone));
}

// "" while people can answer, otherwise why not: "off", "deadline", "early", "late" or "ended".
export function rsvpClosed(event, now = new Date()) {
  const rsvp = rsvpSettings(event);
  if (["Ended", "Cancelled"].includes(event?.status)) return "ended";
  if (takesRsvp(event) && rsvp.enabled === false) return "off";
  const past = (day) => {
    const edge = dayEdge(day, event?.timezone, true);
    return Boolean(edge) && edge <= now;
  };
  if (past(rsvp.deadline)) return "deadline";
  const opens = dayEdge(event?.registrationForm?.opensAt, event?.timezone);
  if (opens && opens > now) return "early";
  return past(event?.registrationForm?.closesAt) ? "late" : "";
}

export const CLOSED_LABELS = {
  off: "Not taking RSVPs",
  deadline: "RSVPs have closed",
  early: "Registration opens soon",
  late: "Registration has closed",
  ended: "This event has ended",
};

// How many people one answer may bring along.
export function guestLimit(event) {
  const rsvp = rsvpSettings(event);
  const plus = rsvp.allowGuests ? Math.min(50, Math.max(1, Math.floor(Number(rsvp.maxGuests)) || 1)) : 0;
  const form = event?.registrationForm;
  const group = form?.group ? Math.min(50, Math.floor(Number(form.groupMax)) || 10) - 1 : 0;
  return Math.max(plus, group);
}

export const asksGuestNames = (event) => rsvpSettings(event).collectGuestNames !== false || Boolean(event?.registrationForm?.group);

// Guests of a hybrid event say which side they'll join, because each side has its own number of places.
export const asksAttendance = (event) => event?.type === "Hybrid" && takesRsvp(event);
export const ATTENDANCE = [["in-person", "In person"], ["online", "Online"]];
export const attendanceLeft = (event, mode) => {
  const left = event?.attendance?.[mode === "online" ? "online" : "inPerson"];
  return left === null || left === undefined ? Infinity : Number(left);
};

const isContactQuestion = (q) => /^(full\s*)?name$|^e-?mail$/i.test(String(q?.label || "").trim());

// The questions to ask, given the answers so far. A form's conditional question is required once it shows.
export function questionsToAsk(event, answers = {}) {
  return list(event?.questions)
    .filter((q) => q?.id && q.label && !isContactQuestion(q) && isFieldVisible(q, answers))
    .map((q) => ({ ...q, required: Boolean(q.required || q.requiredWhenShown) }));
}

// Checks a posted answer. Returns { problem } or { value } holding only what may be saved.
// `atDoor` skips the questions: a kiosk only takes a name and an address.
export function readAnswer(event, body, { keepEmail = false, atDoor = false } = {}) {
  const response = RESPONSES.includes(body?.response) ? body.response : "yes";
  const name = text(body?.name, 120);
  const email = text(body?.email, 254).toLowerCase();
  if (!keepEmail && !name) return { problem: "Enter your name." };
  if (!keepEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { problem: "Enter a valid email address." };
  if (response === "maybe" && (!rsvpSettings(event).allowMaybe || !takesRsvp(event))) return { problem: "This event needs a yes or a no." };
  const attending = asksAttendance(event) && response !== "no" ? (atDoor ? "in-person" : ATTENDANCE.some(([mode]) => mode === body?.attending) ? body.attending : keepEmail ? null : "") : null;
  if (attending === "") return { problem: "Choose whether you'll join in person or online." };
  const base = { response, attending, name, email, phone: text(body?.phone, 40), listed: body?.listed === true };
  if (response === "no") return { value: { ...base, listed: false, plusOnes: [], partySize: 1, answers: {} } };

  const limit = guestLimit(event);
  const guests = list(body?.plusOnes);
  if (guests.length > limit) return { problem: limit ? `You can bring up to ${limit} ${limit === 1 ? "guest" : "guests"}.` : "This event doesn't allow extra guests." };
  const plusOnes = guests.map((g) => ({ name: text(g?.name, 120), email: text(g?.email, 254).toLowerCase() }));
  const unnamed = asksGuestNames(event) ? plusOnes.findIndex((g) => !g.name) : -1;
  if (unnamed >= 0) return { problem: `Enter a name for guest ${unnamed + 1}.` };

  const given = body?.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? body.answers : {};
  const questions = atDoor ? [] : questionsToAsk(event, given);
  const answers = {};
  for (const q of questions) {
    const value = given[q.id];
    if (value === undefined || value === null) continue;
    if (q.type === "checkbox") answers[q.id] = value === true;
    else if (q.type === "select" && value !== "" && !list(q.options).map(String).includes(String(value))) return { problem: `Choose one of the options for ${q.label}.` };
    else answers[q.id] = text(value, MAX_TEXT);
  }
  const problem = validateFields(questions, answers);
  if (problem) return { problem };
  // Diet and access answers come from the project's own questions, one string or a list each.
  for (const [key, value] of Object.entries(given)) {
    if (!key.startsWith("dietary:") || Object.keys(answers).length > 200) continue;
    answers[key.slice(0, 120)] = Array.isArray(value) ? value.slice(0, 30).map((v) => text(v)) : text(value, MAX_TEXT);
  }
  return { value: { ...base, plusOnes, partySize: Math.min(50, Math.max(1, Math.floor(Number(body?.partySize)) || 1)), answers } };
}

// Checkout sends answers under their question's wording, with diet and access needs already joined. This puts them back under the questions.
export function answersByQuestion(event, { answers, dietary = "", accessibility = "" } = {}) {
  const given = answers && typeof answers === "object" && !Array.isArray(answers) ? answers : {};
  const out = Object.fromEntries(Object.entries(given).filter(([key]) => key.startsWith("dietary:")));
  for (const q of list(event?.questions)) {
    if (!q?.id || !q.label) continue;
    if (Object.hasOwn(given, q.label)) out[q.id] = given[q.label];
    else if (dietary && /diet|allerg/i.test(q.label)) out[q.id] = q.type === "checkbox" ? true : dietary;
    else if (accessibility && /accessib|mobility|disab/i.test(q.label)) out[q.id] = q.type === "checkbox" ? true : accessibility;
  }
  return out;
}

// Database errors as something a guest can act on.
export function rsvpError(message, detail = "") {
  const text = String(message || "");
  if (/EVENT_FULL/.test(text)) return { status: 409, code: "full", error: "This event is full." };
  if (/NOT_ENOUGH_ROOM/.test(text)) return { status: 409, code: "room", error: Number(detail) > 0 ? `There's only room for ${detail} of you.` : "There isn't room for more guests." };
  if (/MODE_FULL/.test(text)) return detail === "online" ? { status: 409, code: "mode_full", error: "There are no online places left for that many people." } : { status: 409, code: "mode_full", error: "There are no in-person places left for that many people. You can still ask to join online." };
  if (/TOO_MANY_GUESTS/.test(text)) return { status: 400, code: "guests", error: "That's more guests than this event allows." };
  if (/CHANGES_OFF/.test(text)) return { status: 403, code: "changes_off", error: "The organizer has turned off changes for this event. Contact them if your plans have changed." };
  if (/ALREADY_CHECKED_IN/.test(text)) return { status: 409, code: "checked_in", error: "You're already checked in." };
  if (/DECLINED/.test(text)) return { status: 403, code: "declined", error: "The organizer couldn't offer you a place this time." };
  if (/MAYBE_OFF/.test(text)) return { status: 400, code: "maybe_off", error: "This event needs a yes or a no." };
  if (/NOT_FOUND/.test(text)) return { status: 404, code: "missing", error: "We couldn't find that registration." };
  return null;
}
