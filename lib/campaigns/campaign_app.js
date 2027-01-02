import { safeEqual } from "@/lib/api_webhooks/crypto";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { adminClient } from "@/lib/supabase/admin";

import { loadSenders } from "../messaging/context.js";
import { countPicked } from "../messaging/people.js";
import { splitName } from "../messaging/render.js";

import { resolveAudience } from "./audience.js";

// What Geiger Campaign, which sends the campaigns made here, asks this app: who should get one, and who said no.
// Server to server with a shared secret. Nobody is written to from here.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCES = ["event", "followers", "contacts", "segment"];
const CHANGES = ["unsubscribed", "resubscribed", "bounced", "complained"];
const MOST_PEOPLE = 5000;
const MOST_ADDRESSES = 1000;
// Addresses per look-up of the tickets.
const TICKETS_AT_ONCE = 1000;

const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
// 409 is an answer about the campaign that its owner should read; a 5xx is tried again.
const refuse = (error) => reply({ error }, 409);
const isId = (value) => typeof value === "string" && UUID.test(value);

// Checks the caller, then answers with work(sb, body).
export async function answerCampaign(request, label, work) {
  const secret = process.env.EVENTS_CAMPAIGN_SECRET;
  if (!secret) return reply({ error: "The link with Geiger Campaign isn't set up.", code: "not_configured" }, 503);
  if (!safeEqual(request.headers.get("authorization") || "", `Bearer ${secret}`)) return reply({ error: "Unauthorized." }, 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !isId(body.projectId)) return reply({ error: "A project is required." }, 400);
  const sb = adminClient();
  if (!sb) return reply({ error: "Not available." }, 503);
  try {
    return await work(sb, body);
  } catch (error) {
    console.error(`[campaigns.campaign_app.${label}]`, error?.message);
    return reply({ error: "Couldn't answer. Try again." }, 500);
  }
}

// The event, when it belongs to this project.
async function loadEvent(sb, projectId, eventId) {
  const { data, error } = await sb.from("events").select("*").eq("project_id", projectId).eq("id", eventId).maybeSingle();
  if (error) throw new Error(`event: ${error.message}`);
  return data;
}

async function ticketNames(sb, eventId, emails) {
  const names = new Map();
  for (let i = 0; i < emails.length; i += TICKETS_AT_ONCE) {
    const { data, error } = await sb.rpc("guest_email_context", { p_event_ids: [eventId], p_emails: emails.slice(i, i + TICKETS_AT_ONCE) });
    if (error) throw new Error(`tickets: ${error.message}`);
    for (const order of data?.orders || []) {
      const email = String(order.buyer_email || "").trim().toLowerCase();
      if (!order.cancelled_at && order.ticket_name && !names.has(email)) names.set(email, order.ticket_name);
    }
  }
  return names;
}

// { projectId, eventId?, audience: { source, eventId?, guests?, segmentId?, consentOnly?, skipGoing? }, want: "details" | "people", after?, limit? }
// -> { sender, values, event } and for "people" also { counts, people, next }. Pages go by address, so someone who joins
// in between is never missed or repeated.
export async function campaignAudience(sb, body, { baseUrl }) {
  const { projectId } = body;
  const audience = body.audience && typeof body.audience === "object" ? body.audience : {};
  const eventId = isId(body.eventId) ? body.eventId : null;
  const guestsOf = audience.source === "event" ? (isId(audience.eventId) ? audience.eventId : eventId) : null;
  const about = eventId || guestsOf;
  const [senders, event] = await Promise.all([loadSenders(sb, [projectId]), about ? loadEvent(sb, projectId, about) : null]);
  if (about && !event) return refuse("The event this campaign is about isn't in this workspace any more.");

  const sender = senders.get(projectId) || {};
  const gone = Boolean(event && (event.deleted_at || event.status === "Cancelled"));
  const details = {
    sender: { name: sender.name || "", replyTo: sender.replyTo || "", address: sender.footerAddress || "" },
    values: {
      organizer: sender.name || event?.organizer || "",
      ...(event ? { event_name: event.name || "", event_date: eventWhen(event) || "", venue: eventWhere(event) || "", event_link: `${baseUrl}/e/${event.id}` } : {}),
    },
    event: { cancelled: gone },
  };
  if (body.want !== "people") return reply(details);

  if (!SOURCES.includes(audience.source)) return refuse("Choose who should get this campaign.");
  if (audience.source === "event" && !guestsOf) return refuse("Choose whose guests to write to.");
  if (audience.source === "segment" && !isId(audience.segmentId)) return refuse("Choose a segment.");
  const picked = await resolveAudience(sb, {
    projectId,
    channel: "email",
    // An invitation leaves out whoever is already going.
    type: audience.skipGoing === true && eventId ? "invite" : "newsletter",
    eventId,
    segmentId: audience.source === "segment" ? audience.segmentId : null,
    audience: {
      source: audience.source === "segment" ? "contacts" : audience.source,
      ...(guestsOf ? { eventId: guestsOf } : {}),
      guests: audience.guests,
      ...(typeof audience.consentOnly === "boolean" ? { consentOnly: audience.consentOnly } : {}),
    },
  });
  const counts = countPicked(picked);
  const after = typeof body.after === "string" ? body.after : "";
  const limit = Math.min(MOST_PEOPLE, Math.max(1, Math.trunc(Number(body.limit)) || MOST_PEOPLE));
  const rest = picked.filter((p) => !p.skip && p.address > after).sort((a, b) => (a.address < b.address ? -1 : 1));
  const page = rest.slice(0, limit);
  const tickets = guestsOf ? await ticketNames(sb, guestsOf, page.map((p) => p.address)) : new Map();
  return reply({
    ...details,
    counts: { total: counts.total, reasons: Object.entries(counts.reasons).map(([key, people]) => ({ key, people })) },
    people: page.map(({ person, address }) => {
      const { first, last } = splitName(person.name);
      const ticket = tickets.get(address);
      return { email: address, firstName: first, lastName: last, ...(ticket ? { values: { ticket_type: ticket } } : {}) };
    }),
    next: rest.length > page.length ? page[page.length - 1].address : null,
  });
}

// { projectId, check: [address] } -> { stop: [{ address, reason, from }] }: who must not be written to. `from` is
// "campaign" when Geiger Campaign recorded it.
// { projectId, changes: [{ email, change }] } -> { ok, taken }: what people decided on Campaign's side.
export async function campaignOptouts(sb, body) {
  if (Array.isArray(body.check)) {
    if (body.check.length > MOST_ADDRESSES) return reply({ error: `Ask about at most ${MOST_ADDRESSES} addresses.` }, 400);
    const { data, error } = await sb.rpc("campaign_stops", { p_project: body.projectId, p_addresses: body.check.map(String) });
    if (error) throw new Error(`stops: ${error.message}`);
    return reply({ stop: (data || []).map((s) => ({ address: s.address, reason: s.reason, ...(s.source ? { from: s.source } : {}) })) });
  }
  if (!Array.isArray(body.changes) || body.changes.length > MOST_ADDRESSES) return reply({ error: "Send `check` or `changes`." }, 400);
  const changes = body.changes.filter((c) => typeof c?.email === "string" && CHANGES.includes(c.change)).map(({ email, change }) => ({ email, change }));
  const { data, error } = await sb.rpc("campaign_changes", { p_project: body.projectId, p_changes: changes });
  if (error) throw new Error(`changes: ${error.message}`);
  return reply({ ok: true, taken: Number(data) || 0 });
}
