import { rows } from "@/lib/conference/db";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";
import { loadMemberGrants } from "@/lib/portal/grants";
import { resolveItemGrant } from "@/lib/live/access";
import { purchaseLabel, purchasedItems } from "@/lib/live/room_sales_server";
import { eventIdsOf, itemState, needOf, roomPlayer } from "@/lib/live/rooms";
import { ticketItems } from "@/lib/live/watch_server";

const LIBRARY_MODULES = ["recording", "simulive", "webinar"];
const COLUMNS = "id, module, name, status, cover_url, config, project_id, starts_at, ends_at, created_at";
const asObject = (v) => (v && typeof v === "object" ? v : {});

// A webinar joins the library once it's over and has a replay. Until then it's under Live.
const inLibrary = (item, state) => LIBRARY_MODULES.includes(item.module) && Boolean(state?.open) && (item.module !== "webinar" || state.state === "Replay");

const shape = ({ item, state, eventName = "", planName = "", expiresAt = null }) => {
  const config = asObject(item.config);
  return {
    id: item.id, kind: item.module, name: item.name || "Untitled recording", videoUrl: state.source, player: roomPlayer(state.source, { startAt: state.startAt, captions: config.captionsOn === true }), live: state.state === "Live", thumbnailUrl: item.cover_url || "",
    session: config.session ?? "", speaker: config.speaker || config.presenter || "", duration: config.duration ?? "", recordedAt: config.recordedAt ?? "", premiereAt: item.starts_at || "", description: config.description ?? "", tags: Array.isArray(config.tags) ? config.tags : [], eventName, planName, expiresAt,
  };
};

const libraryQuery = (sb, only) => {
  const query = sb.from("conference_records").select(COLUMNS).in("module", LIBRARY_MODULES).is("deleted_at", null);
  return only ? query.eq("id", only) : query;
};

async function membershipFilms(sb, email, only) {
  const prepared = await loadMemberGrants(sb, email);
  if (!prepared) return [];
  const { grants, planIdsByProject, planExpiry, planName, events, projectIds } = prepared;
  const items = await rows(selectAll(() => libraryQuery(sb, only).in("project_id", projectIds).order("created_at", { ascending: false }).order("id")), "films");
  const out = [];
  for (const item of items) {
    const config = asObject(item.config);
    const state = itemState(item);
    if (!inLibrary(item, state)) continue;
    const eventIds = eventIdsOf(config);
    const grant = resolveItemGrant({ access: config.access, eventIds, projectId: item.project_id, grants, planIdsByProject, planExpiry, planName, events });
    if (!grant.granted || (grant.expiresAt && new Date(grant.expiresAt).getTime() <= Date.now())) continue;
    out.push({ item, state, eventName: eventIds.map((id) => events[id]?.name).filter(Boolean)[0] || "", planName: grant.via, expiresAt: grant.expiresAt });
  }
  return out;
}

// Replays of webinars open to everyone, for somebody who registered without a ticket or a membership.
async function registeredReplays(sb, email, only) {
  const places = await rows(selectAll(() => sb.from("room_places").select("id, room_id").eq("email", email).order("id")), "places");
  const ids = [...new Set(places.map((p) => p.room_id))].filter((id) => !only || id === only).slice(0, 200);
  if (!ids.length) return [];
  const items = (await rows(sb.from("conference_records").select(COLUMNS).in("id", ids).eq("module", "webinar").is("deleted_at", null), "replays"))
    .map((item) => ({ item, state: itemState(item) }))
    .filter((r) => inLibrary(r.item, r.state) && eventIdsOf(r.item.config).length && !needOf(r.item, { signedIn: true, registered: true }));
  if (!items.length) return [];
  const names = new Map((await rows(sb.from("events").select("id, name").in("id", [...new Set(items.flatMap((r) => eventIdsOf(r.item.config)))]).is("deleted_at", null), "events")).map((e) => [e.id, e.name || ""]));
  return items.map((r) => ({ ...r, eventName: names.get(eventIdsOf(r.item.config)[0]) || "", planName: "You registered" }));
}

// Leaves out replays the event's own Watch page wouldn't show this person: its event is a draft again, or locked for them.
async function withOpenEvents(sb, email, found) {
  const eventOf = (f) => (f.item.module === "webinar" ? eventIdsOf(f.item.config)[0] || "" : "");
  const ids = [...new Set(found.map(eventOf).filter(Boolean))];
  const gates = await Promise.all(ids.map((id) => rows(sb.rpc("event_page_gate", { p_event: id, p_emails: [email] }), "gate")));
  const open = new Set(ids.filter((_, i) => gates[i].via && !gates[i].draft));
  return found.filter((f) => !eventOf(f) || open.has(eventOf(f)));
}

// Everything a member can watch right now, through a membership, a ticket, a registration or a purchase. `only` narrows it to one item.
export async function listMemberWatchlist(address, { tickets = true, only = "" } = {}) {
  const sb = adminClient();
  const email = String(address || "").trim().toLowerCase();
  if (!sb || !email) return [];
  try {
    const [byPlan, byTicket, byPlace, bought] = await Promise.all([membershipFilms(sb, email, only), tickets ? ticketItems(email) : [], registeredReplays(sb, email, only), purchasedItems(sb, email, { only })]);
    const found = new Map();
    for (const f of [...byPlan, ...byTicket.filter((t) => !t.need && inLibrary(t.item, t.state)).map((t) => ({ item: t.item, state: t.state, eventName: t.eventName, planName: "Your ticket" })), ...byPlace]) if (!found.has(f.item.id)) found.set(f.item.id, f);
    const open = await withOpenEvents(sb, email, [...found.values()]);
    // What somebody paid for stays theirs when the event's own page closes.
    for (const b of bought) if (inLibrary(b.item, b.state) && !open.some((f) => f.item.id === b.item.id)) open.push({ ...b, planName: purchaseLabel(b.purchase), expiresAt: b.purchase.expires_at });
    return open.map(shape);
  } catch (error) {
    console.error("[portal.watch.library]", error);
    return [];
  }
}
