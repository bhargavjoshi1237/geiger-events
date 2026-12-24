import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";

import { mergeValues } from "./render.js";

// Everything a batch of messages refers to, read once.

const unique = (list) => [...new Set(list.filter(Boolean))];
const lower = (v) => String(v || "").trim().toLowerCase();

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data || [];
}

// How each project presents itself: sender name, footer, defaults.
export async function loadSenders(sb, projectIds) {
  const ids = unique(projectIds);
  const [settings, profiles, projects] = await Promise.all([
    rows(sb.from("campaign_settings").select("project_id,config").in("project_id", ids).is("deleted_at", null), "settings"),
    rows(sb.from("organiser_profile").select("project_id,display_name").in("project_id", ids).is("deleted_at", null), "organiser"),
    rows(sb.schema("public").from("projects").select("id,name").in("id", ids), "projects"),
  ]);
  return new Map(ids.map((id) => {
    const config = settings.find((r) => r.project_id === id)?.config || {};
    const delivery = config.deliverability || {};
    const personal = config.personalization || {};
    const name = String(delivery.fromName || profiles.find((r) => r.project_id === id)?.display_name || projects.find((r) => r.id === id)?.name || "").trim();
    return [id, {
      name,
      replyTo: String(delivery.replyTo || "").trim() || undefined,
      footerAddress: String(delivery.footerAddress || "").trim(),
      unsubscribeText: String(delivery.unsubscribeText || "").trim(),
      track: delivery.track !== false,
      greeting: String(personal.greeting ?? "Hi {{first_name}},"),
      signOff: String(personal.signOff || ""),
      fallbackName: String(personal.fallbackName ?? "there").trim(),
      countryCode: String(config.texting?.countryCode || ""),
    }];
  }));
}

export async function loadContext(sb, sends) {
  const campaignIds = unique(sends.filter((m) => m.source === "campaign").map((m) => m.source_id));
  const eventIds = unique(sends.map((m) => m.event_id));
  const contactIds = unique(sends.map((m) => m.contact_id));
  const emails = unique(sends.filter((m) => m.channel === "email").map((m) => lower(m.address)));
  const [senders, campaigns, events, contacts, people] = await Promise.all([
    loadSenders(sb, sends.map((m) => m.project_id)),
    campaignIds.length ? rows(sb.from("campaigns").select("id,type,content,ab,audience").in("id", campaignIds), "campaigns") : [],
    eventIds.length ? rows(sb.from("events").select("*").in("id", eventIds), "events") : [],
    contactIds.length ? rows(sb.from("contacts").select("id,email,tags").in("id", contactIds), "contacts") : [],
    eventIds.length && emails.length ? rows(sb.rpc("guest_email_context", { p_event_ids: eventIds, p_emails: emails }), "guests") : {},
  ]);
  const eventById = new Map(events.map((e) => [e.id, e]));
  // Webinar emails ask the Watch page's own rules whether this person may still come.
  const webinars = sends.some((m) => m.source === "webinar") ? await import("@/lib/live/webinar_mail").then((m) => m.webinarChecks(sb, sends, eventById)) : new Map();
  return {
    senders,
    webinars,
    campaigns: new Map(campaigns.map((c) => [c.id, c])),
    events: eventById,
    contacts: new Map(contacts.map((c) => [c.id, c])),
    orders: people.orders || [],
  };
}

// What the tags mean for one row.
export function valuesFor(row, context, { baseUrl }) {
  const found = context.events.get(row.event_id);
  // An event id on a draft comes from a browser, so another project's event is treated as missing.
  const event = found?.project_id === row.project_id ? found : null;
  const sender = context.senders.get(row.project_id) || {};
  const contact = context.contacts.get(row.contact_id) || null;
  const email = row.channel === "sms" || row.channel === "whatsapp" ? lower(contact?.email) : lower(row.address);
  const order = context.orders.find((o) => o.event_id === row.event_id && lower(o.buyer_email) === email && !o.cancelled_at);
  return {
    event,
    sender,
    tags: contact?.tags || [],
    values: mergeValues({
      name: row.name, email, fallbackName: sender.fallbackName, event, organizer: sender.name,
      eventWhen: event ? eventWhen(event) : "", eventWhere: event ? eventWhere(event) : "",
      eventUrl: event ? `${baseUrl}/e/${event.id}` : "", ticketType: order?.ticket_name || "",
    }),
  };
}
