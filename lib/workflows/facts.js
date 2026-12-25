import { orderLines } from "@/lib/orders/lines";

const lower = (v) => String(v || "").trim().toLowerCase();
const exact = (v) => v.replace(/[%_\\]/g, "\\$&");

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// Everything a run knows about the person it's for, read fresh so a tag added by an earlier step counts.
export async function loadFacts(sb, { projectId, eventId, data }) {
  const email = lower(data.email);
  const [contacts, orders, registrations, member, event] = await Promise.all([
    email ? rows(sb.from("contacts").select("*").eq("project_id", projectId).ilike("email", exact(email)).is("deleted_at", null).order("created_at"), "contacts") : [],
    email ? rows(sb.from("event_orders").select("*").eq("project_id", projectId).ilike("buyer_email", exact(email)).is("cancelled_at", null).limit(500), "orders") : [],
    email ? rows(sb.from("registrations").select("id,event_id,phone,status").eq("project_id", projectId).ilike("email", exact(email)).is("deleted_at", null).limit(500), "registrations") : [],
    email ? rows(sb.from("membership_members").select("id,expires_at").eq("project_id", projectId).ilike("email", exact(email)).eq("status", "Active").is("deleted_at", null).limit(20), "members") : [],
    eventId ? rows(sb.from("events").select("*").eq("id", eventId).eq("project_id", projectId).maybeSingle(), "event") : null,
  ]);
  const order = orders.find((o) => o.id === data.orderId) || orders.find((o) => o.event_id === eventId) || (data.orderId ? await rows(sb.from("event_orders").select("*").eq("id", data.orderId).eq("project_id", projectId).maybeSingle(), "order") : null);
  const others = new Set([...orders, ...registrations.filter((r) => ["Confirmed", "Checked-in"].includes(r.status))].map((r) => r.event_id).filter((id) => id && id !== eventId));
  const contact = contacts[0] || null;
  return {
    event,
    order: order || null,
    contact,
    person: {
      contactId: contact?.id || null, name: data.name || contact?.name || "", email, phone: data.phone || contacts.find((c) => c.phone)?.phone || registrations.find((r) => r.phone)?.phone || "",
      tags: contact?.tags || [], blocked: contacts.some((c) => c.blocked), consentEmail: contacts.some((c) => c.consent_email), consentSms: contacts.some((c) => c.consent_sms),
    },
    tags: contacts.flatMap((c) => c.tags || []),
    tickets: order ? [...new Set([...orderLines(order).map((l) => l.name), order.ticket_name].filter(Boolean))] : [],
    total: order ? Number(order.total) || 0 : null,
    visits: others.size,
    isMember: member.some((m) => !m.expires_at || new Date(m.expires_at) > new Date()),
  };
}
