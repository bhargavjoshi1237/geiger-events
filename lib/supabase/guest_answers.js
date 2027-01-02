"use client";

import { normalizePackages } from "@/lib/events/packages";
import { DIETARY_ANSWER_PREFIX } from "@/lib/events/registration_answers";
import { packageIds } from "@/lib/orders/extras";
import { emailPattern } from "@/lib/portal/email_pattern";
import { answerRef, answersByOrder, answersLine, attendeeAnswers, formAnswers, guestAnswers, orderAnswers } from "@/lib/registrations/answers";

import { createClient } from "./client";
import { getDietaryConfig } from "./dietary";
import { isSupabaseConfigured } from "./events";
import { listRegistrations, listRegistrationsByEvent, normalizeRegistration } from "./registrations";
import { selectAll } from "./select_all";
import { listTicketAnswers } from "./ticket_questions";

// What guests answered and what an order came with, gathered for the order screens, the Answers view and the exports.
// Pure: console.error on failure, return null; never throw, never toast.

const ORDER_COLUMNS =
  "id, event_id, buyer_name, buyer_email, created_at, group:metadata->group, client_ref:metadata->>clientRef, session_ref:stripe_payment_details->checkoutSession->metadata->>clientRef";

// Just enough of each order to tell whose answers are whose.
async function listOrderRefs({ projectId, eventId }) {
  const { data, error } = await selectAll(() => {
    const query = createClient().from("event_orders").select(ORDER_COLUMNS);
    return (eventId ? query.eq("event_id", eventId) : query.eq("project_id", projectId)).order("created_at").order("id");
  });
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({
    id: row.id, eventId: row.event_id, name: row.buyer_name ?? "", email: row.buyer_email ?? "", createdAt: row.created_at,
    group: row.group ?? null, clientRef: row.client_ref || row.session_ref || "",
  }));
}

// The dietary questions' names, read only when an answer needs them.
async function inquiryFor(projectId, registrations) {
  const asked = registrations.some((r) => Object.keys(r.answers || {}).some((key) => key.startsWith(DIETARY_ANSWER_PREFIX)));
  return asked ? (await getDietaryConfig(projectId))?.questions || [] : [];
}

// Everyone who answered something, at one event or in the whole project: see guestAnswers(). Null when it can't be read.
export async function listGuestAnswers({ projectId, eventId = null, registrations = null }) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const [people, rows] = await Promise.all([
      registrations || (eventId ? listRegistrationsByEvent(eventId) : listRegistrations(projectId)),
      listTicketAnswers({ projectId, eventId }),
    ]);
    if (!people || !rows) return null;
    const loose = rows.some((row) => row.clientRef && !row.registrationId);
    const [inquiry, orders] = await Promise.all([inquiryFor(projectId, people), loose ? listOrderRefs({ projectId, eventId }) : []]);
    return guestAnswers({ registrations: people, rows, orders, inquiry });
  } catch (e) {
    console.error("[guestAnswers.list]", e);
    return null;
  }
}

// Dietary and accessibility needs are shown and exported on their own.
const withoutNeeds = (registration) => ({ ...registration, dietary: "", accessibility: "" });

// Each registration's other answers as text, by its id. Null when they can't be read.
export async function listRegistrationAnswers({ projectId, eventId = null, registrations }) {
  const people = await listGuestAnswers({ projectId, eventId, registrations: registrations.map(withoutNeeds) });
  return people && new Map(people.map((p) => [p.id, answersLine(p)]));
}

// One registration's other answers: `{ form, attendees }`. Null when they can't be read.
export async function getRegistrationAnswers(registration) {
  if (!registration?.eventId || !isSupabaseConfigured()) return null;
  const [inquiry, rows] = await Promise.all([
    inquiryFor(registration.projectId, [registration]),
    listTicketAnswers({ eventId: registration.eventId, registrationIds: [registration.id] }),
  ]);
  return rows && { form: formAnswers(withoutNeeds(registration), inquiry), attendees: attendeeAnswers(rows) };
}

// What each of these orders answered, as text by order id. Null when it can't be read.
export async function listOrderAnswers({ projectId, eventId = null, orders }) {
  if (!projectId || !isSupabaseConfigured()) return null;
  const [registrations, rows] = await Promise.all([
    eventId ? listRegistrationsByEvent(eventId) : listRegistrations(projectId),
    listTicketAnswers({ projectId, eventId }),
  ]);
  if (!registrations || !rows) return null;
  return answersByOrder(orders, { rows, registrations, inquiry: await inquiryFor(projectId, registrations) });
}

async function registrationsOf(order) {
  const { data, error } = await createClient()
    .from("registrations")
    .select("*")
    .eq("event_id", order.eventId)
    .ilike("email", emailPattern(order.group?.organizer || order.email))
    .is("deleted_at", null)
    .limit(50);
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeRegistration);
}

async function ticketsAndPackages(order) {
  const { data, error } = await createClient().from("events").select("tickets:metadata->tickets, packages:metadata->packages").eq("id", order.eventId).maybeSingle();
  if (error) throw new Error(error.message);
  const tickets = Array.isArray(data?.tickets) ? data.tickets : [];
  const ids = packageIds(order);
  return {
    ticketNames: new Map(tickets.map((t) => [String(t.id), t.name || "Ticket"])),
    packages: ids.length ? normalizePackages(data?.packages).items.filter((p) => ids.includes(String(p.id))) : [],
  };
}

// What one order came with besides its money: `{ ticketNames, packages, form, attendees }`. Null when it can't be read.
export async function getOrderExtras(order) {
  if (!order?.eventId || !isSupabaseConfigured()) return null;
  try {
    const ref = answerRef(order);
    const [event, registrations, byRef] = await Promise.all([
      ticketsAndPackages(order),
      order.email || order.group?.organizer ? registrationsOf(order) : [],
      ref ? listTicketAnswers({ eventId: order.eventId, clientRef: ref }) : [],
    ]);
    if (!byRef) return null;
    const ids = registrations.map((r) => r.id);
    const rows = byRef.length || !ids.length ? byRef : await listTicketAnswers({ eventId: order.eventId, registrationIds: ids });
    if (!rows) return null;
    const { registration, attendees } = orderAnswers(order, { rows, registrations });
    const inquiry = registration ? await inquiryFor(order.projectId, [registration]) : [];
    return { ...event, attendees, form: registration ? formAnswers(registration, inquiry) : [] };
  } catch (e) {
    console.error("[guestAnswers.order]", e);
    return null;
  }
}
