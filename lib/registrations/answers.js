import { DIETARY_ANSWER_PREFIX } from "../events/registration_answers.js";

// What people answered when they registered or bought, put together for the order screens, the Answers view and the exports. Pure.

const HOUR = 3_600_000;
const clean = (value) => String(value || "").trim().toLowerCase();
function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key && !groups.has(key)) groups.set(key, []);
    if (key) groups.get(key).push(row);
  }
  return groups;
}
const isBlank = (value) => value == null || value === "" || value === false || (Array.isArray(value) && !value.length);

export function answerText(value) {
  if (isBlank(value)) return "";
  if (value === true) return "Yes";
  return Array.isArray(value) ? value.map(String).join(", ") : String(value);
}

// One registration's answers to the event's own questions and its form. `inquiry` names the dietary questions, which are kept by id.
export function formAnswers(registration, inquiry = []) {
  const names = new Map((inquiry || []).map((q) => [String(q.id), q.label]));
  const nameOf = (key) => (key.startsWith(DIETARY_ANSWER_PREFIX) ? names.get(key.slice(DIETARY_ANSWER_PREFIX.length)) || "Dietary or accessibility question" : key);
  return [
    { question: "Dietary needs", text: answerText(registration?.dietary) },
    { question: "Accessibility needs", text: answerText(registration?.accessibility) },
    ...Object.entries(registration?.answers || {}).map(([key, value]) => ({ question: nameOf(key), text: answerText(value) })),
  ].filter((a) => a.text);
}

// Ticket answers a person at a time: [{ seat, ticketRef, answers }], `seat` being the place in the order, from 0.
export function attendeeAnswers(rows) {
  const seats = new Map();
  for (const row of rows || []) {
    const text = answerText(row.value);
    if (!text) continue;
    const seat = Number(row.seatIndex) || 0;
    if (!seats.has(seat)) seats.set(seat, { seat, ticketRef: row.ticketRef || null, answers: [] });
    seats.get(seat).answers.push({ question: row.question || "Question", text });
  }
  return [...seats.values()].sort((a, b) => a.seat - b.seat);
}

// The reference checkout saves ticket answers under before the buyer has paid.
export const answerRef = (order) => order?.clientRef || order?.stripePaymentDetails?.checkoutSession?.metadata?.clientRef || "";

// A group booking is one order per person, all filed under whoever booked it.
const bookedBy = (order) => clean(order?.group?.organizer || order?.email);

// The registration an order filed: the same person's, made within an hour of it. Null when that can't be told.
export function registrationOf(order, registrations) {
  const email = bookedBy(order);
  const at = Date.parse(order?.createdAt);
  if (!email || Number.isNaN(at)) return null;
  const close = (registrations || [])
    .filter((r) => r.eventId === order.eventId && clean(r.email) === email)
    .map((r) => ({ r, gap: Math.abs(Date.parse(r.createdAt) - at) }))
    .filter(({ gap }) => gap <= HOUR)
    .sort((a, b) => a.gap - b.gap);
  return close[0]?.r || null;
}

// One order's ticket answers and the registration they belong with. A group's order holds one person, so it shows only theirs.
export function orderAnswers(order, { rows = [], registrations = [] }) {
  const ref = answerRef(order);
  const saved = ref ? rows.filter((row) => row.clientRef === ref) : [];
  const linked = saved.find((row) => row.registrationId)?.registrationId;
  const registration = registrations.find((r) => r.id === linked) || registrationOf(order, registrations);
  const own = saved.length || !registration ? saved : rows.filter((row) => row.registrationId === registration.id);
  const attendees = attendeeAnswers(own);
  const place = order?.group?.id ? Number(order.group.index) || 0 : null;
  return { registration, attendees: place == null ? attendees : attendees.filter((a) => a.seat === place) };
}

// Each order's answers as one line of text, by order id, for an export. Looked up rather than searched, as an arena has thousands of both.
export function answersByOrder(orders, { rows = [], registrations = [], inquiry = [] }) {
  const personKey = (eventId, email) => `${eventId} ${email}`;
  const people = groupBy(registrations, (r) => personKey(r.eventId, clean(r.email)));
  const byRef = groupBy(rows, (row) => row.clientRef);
  const byRegistration = groupBy(rows, (row) => row.registrationId);
  return new Map(orders.map((order) => {
    const mine = people.get(personKey(order.eventId, bookedBy(order))) || [];
    const own = [...new Set([...(byRef.get(answerRef(order)) || []), ...mine.flatMap((r) => byRegistration.get(r.id) || [])])];
    const { registration, attendees } = orderAnswers(order, { rows: own, registrations: mine });
    return [order.id, answersLine({ form: registration ? formAnswers(registration, inquiry) : [], attendees })];
  }));
}

// Everyone at an event who answered something, newest first. Answers from checkouts nobody paid for are left out.
export function guestAnswers({ registrations = [], rows = [], orders = [], inquiry = [] }) {
  const byRegistration = groupBy(rows, (row) => row.registrationId);
  const people = registrations.map((r) => ({
    id: r.id, eventId: r.eventId, name: r.name, email: r.email, status: r.status, createdAt: r.createdAt,
    form: formAnswers(r, inquiry),
    attendees: attendeeAnswers(byRegistration.get(r.id)),
  }));

  // Someone approved before they paid answered again at checkout, and nothing tied those answers to their registration.
  const loose = groupBy(rows, (row) => !row.registrationId && row.clientRef);
  for (const order of orders) {
    const mine = loose.get(answerRef(order));
    if (!mine) continue;
    loose.delete(answerRef(order));
    const attendees = attendeeAnswers(mine);
    const known = people.find((p) => p.eventId === order.eventId && clean(p.email) === bookedBy(order));
    if (known) known.attendees = attendees;
    else people.push({ id: order.id, eventId: order.eventId, name: order.name, email: order.group?.organizer || order.email, status: "", createdAt: order.createdAt, form: [], attendees });
  }
  return people.filter((p) => p.form.length || p.attendees.length).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// One person's answers as one line of text, for a single cell of an export.
export function answersLine({ form = [], attendees = [] }) {
  const words = (answers) => answers.map((a) => `${a.question}: ${a.text}`);
  const many = attendees.length > 1;
  return [...words(form), ...attendees.flatMap((a) => (many ? [`Attendee ${a.seat + 1} (${words(a.answers).join("; ")})`] : words(a.answers)))].join("; ");
}

// A sheet with a column per question and a row per attendee. Answers given once for the whole booking stand in its first row only.
export function answerTable(people) {
  const questions = new Set();
  const rows = people.flatMap((person) => {
    const attendees = person.attendees.length ? person.attendees : [{ seat: null, ticketRef: null, answers: [] }];
    return attendees.map(({ seat, ticketRef, answers }, i) => {
      const cells = {};
      for (const { question, text } of [...(i ? [] : person.form), ...answers]) {
        questions.add(question);
        cells[question] = cells[question] ? `${cells[question]}; ${text}` : text;
      }
      return { name: person.name, email: person.email, status: person.status, createdAt: person.createdAt, attendee: seat == null ? "" : seat + 1, ticketRef, cells };
    });
  });
  return { questions: [...questions], rows };
}
