import { eventById, rows } from "@/lib/conference/db";
import { SOLD_ALONE, eventIdsOf, itemState, saleOf } from "@/lib/live/rooms";
import { loadWatch } from "@/lib/live/watch_server";
import { loadMemberGrants } from "@/lib/portal/grants";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";

const EVENTS = 20;

// What a member could buy or rent on its own, from events they hold a place at, bought from before, or that belong to a membership of theirs.
export async function listForSale(address, name = "") {
  const sb = adminClient();
  const email = String(address || "").trim().toLowerCase();
  if (!sb || !email) return [];
  try {
    const [held, bought, grants] = await Promise.all([
      rows(sb.rpc("events_of_guest", { p_email: email }), "events"),
      rows(sb.from("room_purchases").select("event_id").eq("buyer_email", email).in("status", ["paid", "refunded"]).limit(200), "purchases"),
      loadMemberGrants(sb, email),
    ]);
    const guestOf = new Set(held.map((e) => e.event_id));
    const known = new Set([...guestOf, ...bought.map((b) => b.event_id)].filter(Boolean));
    const plans = grants?.projectIds || [];
    const projects = known.size ? (await rows(sb.from("events").select("project_id").in("id", [...known].slice(0, 200)), "projects")).map((e) => e.project_id) : [];
    const all = [...new Set([...projects, ...plans])];
    if (!all.length) return [];

    const items = await rows(selectAll(() => sb.from("conference_records").select("id,project_id,module,name,status,config,starts_at,ends_at").in("project_id", all).in("module", SOLD_ALONE).is("deleted_at", null).order("id")), "items");
    const eventIds = new Set();
    for (const item of items) {
      if (!saleOf(item, itemState(item))) continue;
      const own = eventIdsOf(item.config);
      const at = own.find((id) => known.has(id)) || (plans.includes(item.project_id) ? own[0] : "");
      if (at) eventIds.add(at);
    }

    const out = new Map();
    for (const id of [...eventIds].slice(0, EVENTS)) {
      // The same door the event's Watch page has, because that is where they pay.
      const [event, gate] = await Promise.all([eventById(sb, id), rows(sb.rpc("event_page_gate", { p_event: id, p_emails: [email] }), "gate")]);
      if (!event || !gate?.via || gate.draft) continue;
      const { items: shown } = await loadWatch({ sb, event, emails: [email], email, guest: guestOf.has(id), staff: false, name });
      for (const i of shown) {
        if (i.need !== "buy" || i.full || !i.sale || out.has(i.id)) continue;
        out.set(i.id, { id: i.id, label: i.label, name: i.name, by: i.by, duration: i.duration, state: i.state, startsAt: i.startsAt, sale: i.sale, eventId: id, eventName: event.name || "" });
      }
    }
    return [...out.values()];
  } catch (error) {
    console.error("[portal.for_sale]", error);
    return [];
  }
}
