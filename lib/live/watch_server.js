import { holdsPlace } from "@/lib/agenda/server";
import { eventById, rows } from "@/lib/conference/db";
import { eventGate } from "@/lib/events/page_access/server";
import { loadMemberGrants } from "@/lib/portal/grants";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";

import { resolveItemGrant } from "./access.js";
import { presenceStatsByRoom } from "./presence.js";
import { saleView } from "./room_sales.js";
import { purchaseCheck, saleTerms, startRoomPurchase } from "./room_sales_server.js";
import { eventIdsOf, guestText, itemState, needOf, roomPlayer, saleOf } from "./rooms.js";
import { calendarPath } from "./webinar_content.js";

const COLUMNS = "id,project_id,module,name,status,cover_url,config,starts_at,ends_at";
const KIND = { room: "Live room", webinar: "Webinar", breakout: "Breakout room", simulive: "Broadcast", recording: "Recording" };
const text = (v, max = 4000) => String(v || "").trim().slice(0, max);

// Who opened an event's Watch page. `guest` means a ticket or registration for the event.
export async function watchVisitor(request, eventId) {
  const sb = adminClient();
  const gate = await eventGate(request, eventId);
  if (!sb || !gate.found) return { found: false };
  const event = await eventById(sb, eventId);
  const staff = gate.via === "staff";
  if (!event || (gate.draft && !staff)) return { found: false };
  const emails = gate.visitor.emails;
  let email = "";
  if (gate.open) for (const e of emails) if (await holdsPlace(sb, event.id, e)) { email = e; break; }
  return { sb, found: true, open: gate.open, staff, event, emails, email: email || emails[emails.length - 1] || "", guest: Boolean(email), name: gate.visitor.name || "" };
}

// Every online room and film that belongs to an event. Breakout rooms belong to it through the session they split from.
async function eventItems(sb, event) {
  const of = (modules, narrow) => rows(selectAll(() => narrow(sb.from("conference_records").select(COLUMNS).eq("project_id", event.project_id).in("module", modules).is("deleted_at", null)).order("id")), "rooms");
  const [linked, recordings, sessions, breakouts] = await Promise.all([
    of(["room", "webinar", "simulive"], (q) => q.eq("config->>eventId", event.id)), of(["recording"], (q) => q.contains("config", { eventIds: [event.id] })),
    of(["session"], (q) => q.eq("config->>eventId", event.id)), of(["breakout"], (q) => q.neq("status", "Draft")),
  ]);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return { items: [...linked, ...recordings, ...breakouts.filter((b) => byId.has(b.config?.parentSessionId))], sessions: byId };
}

// Which items a membership opens, for every address the visitor proved is theirs.
export async function memberCheck(sb, event, emails) {
  const held = (await Promise.all(emails.map((e) => loadMemberGrants(sb, e)))).filter(Boolean);
  return (item) => held.some((g) => {
    // Free items need a ticket or a membership that covers this event, so only the membership side is asked here.
    const free = item.config?.access?.free !== false;
    const grant = free ? { granted: g.projectIds.includes(event.project_id), expiresAt: null } : resolveItemGrant({ access: item.config?.access, eventIds: [event.id], projectId: event.project_id, ...g });
    return grant.granted && !(grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now());
  });
}

// { items } for the page and `openable` with the real addresses, which never leave the server until someone opens a room.
export async function loadWatch(visitor, now = Date.now()) {
  const { sb, event, emails, staff, guest } = visitor;
  const { items, sessions } = await eventItems(sb, event);
  const rounds = [...new Set(items.filter((i) => i.module === "breakout").map((i) => i.config.parentSessionId))];
  const [memberOf, purchaseOf, places, figures, stats, captions] = await Promise.all([
    memberCheck(sb, event, emails), purchaseCheck(sb, event.project_id, emails), emails.length ? rows(sb.from("room_places").select("room_id,round_id").eq("project_id", event.project_id).in("email", emails), "places") : [],
    rows(sb.rpc("room_figures", { p_project: event.project_id }), "figures"), presenceStatsByRoom(items.map((i) => i.id)),
    items.length ? rows(selectAll(() => sb.from("recording_captions").select("id,recording_id,language").eq("project_id", event.project_id).eq("status", "ready").eq("shown", true).order("created_at").order("id")), "captions") : [],
  ]);
  const taken = new Map(figures.map((f) => [f.room_id, Number(f.places) || 0]));
  const roomIn = new Map(places.filter((p) => p.round_id && items.some((i) => i.id === p.room_id && i.config.parentSessionId === p.round_id)).map((p) => [p.round_id, p.room_id]));
  const placed = new Set(items.filter((i) => i.module === "breakout" && taken.get(i.id)).map((i) => i.config.parentSessionId));
  if (guest && !staff) {
    for (const round of rounds) {
      if (roomIn.has(round) || !items.some((i) => i.config.parentSessionId === round && i.config.autoAssign === true)) continue;
      const room = await rows(sb.rpc("place_in_round", { p_round: round, p_email: visitor.email, p_name: visitor.name }), "place");
      // rows() turns "no room" into an empty list, so look for the id itself.
      if (typeof room === "string") roomIn.set(round, room);
    }
  }
  const openable = new Map();
  const shown = [];
  const terms = new Map();
  const termsOf = (item) => {
    const key = eventIdsOf(item.config)[0];
    if (!terms.has(key)) terms.set(key, saleTerms(item));
    return terms.get(key);
  };
  for (const item of items) {
    const c = item.config || {};
    const state = itemState(item, now);
    if (!state) continue;
    const round = item.module === "breakout" ? c.parentSessionId : "";
    // Once people have rooms, each sees their own. Before that everyone may pick. A replay needs no registration any more.
    const room = round && (placed.has(round) || roomIn.has(round)) ? roomIn.get(round) || null : undefined;
    const mine = places.some((p) => p.room_id === item.id);
    const purchase = purchaseOf(item);
    const sale = saleOf(item, state, now);
    const who = { staff, signedIn: emails.length > 0, guest, member: memberOf(item), sold: Boolean(sale), registered: state.state === "Replay" || mine, room };
    const need = needOf(item, { ...who, bought: Boolean(purchase) });
    if (need === "other_room") continue;
    // Only when the purchase is what opens it: a ticket or a plan has no end date of its own.
    const owned = purchase && ["buy", "members", "ticket"].includes(needOf(item, who)) ? purchase : null;
    const parent = round ? sessions.get(round)?.config || {} : null;
    const capacity = Number(c.capacity) || 0;
    const left = item.module === "webinar" && capacity ? Math.max(0, capacity - (taken.get(item.id) || 0)) : null;
    const full = left === 0 && state.state !== "Replay" && !mine;
    openable.set(item.id, { item, state, need, full, owned, captions: captions.filter((x) => x.recording_id === item.id) });
    shown.push({
      id: item.id, kind: item.module, label: KIND[item.module], name: item.name || KIND[item.module], description: guestText(item), cover: item.cover_url || "", by: text(c.presenter || c.facilitator || c.speaker || c.topic, 200), duration: text(c.duration, 40),
      state: state.state, open: state.open || staff, startsAt: item.starts_at || "", endsAt: item.ends_at || "", need, ready: Boolean(state.source), watching: stats[item.id]?.liveNow || 0,
      registered: item.module === "webinar" && mine,
      // Kept for people with a place whose webinar hasn't started.
      calendar: item.module === "webinar" && Date.parse(item.starts_at) > now && mine ? calendarPath(event.id, item.id) : "",
      external: item.module === "webinar" && need === "register" ? text(c.registrationUrl, 500) : "",
      left, full, sale: need === "buy" ? sale : null, owned: owned ? { kind: owned.kind, until: owned.expires_at || "" } : null,
      round: parent ? { endsAt: parent.timerEndsAt || "", messages: (Array.isArray(parent.broadcasts) ? parent.broadcasts : []).slice(-8).reverse().map((b) => ({ id: b.id, body: text(b.body, 1000) })) } : null,
    });
  }
  // Prices are only worked out for what this visitor still has to pay for.
  await Promise.all(shown.filter((i) => i.sale).map(async (i) => {
    const own = await termsOf(openable.get(i.id).item);
    i.sale = own && saleView(i.sale, own);
  }));
  const videos = (Array.isArray(event.metadata?.videos) ? event.metadata.videos : []).filter((v) => v?.url).map((v, i) => ({ id: String(v.id || i), name: text(v.title, 200) || "Video", description: text(v.description), player: roomPlayer(v.url) })).filter((v) => v.player.type !== "none");
  const rank = (i) => (i.state === "Live" ? 0 : i.state === "Opening soon" ? 1 : i.state === "Scheduled" ? 2 : 3);
  shown.sort((a, b) => rank(a) - rank(b) || String(a.startsAt || "9").localeCompare(String(b.startsAt || "9")) || a.name.localeCompare(b.name));
  return { items: shown, videos, openable };
}

const NEED = {
  sign_in: ["Sign in first, so we know you're coming.", 401], ticket: ["This is for people with a ticket or a registration. If you booked with another address, sign in with that one.", 403],
  members: ["This is for members only.", 403], buy: ["Buy or rent this first.", 403], register: ["Register first. It takes one click.", 403],
};

export async function openRoom(visitor, id) {
  const { openable } = await loadWatch(visitor);
  const found = openable.get(String(id || ""));
  if (!found) return { error: "This isn't open any more.", status: 404 };
  if (found.need) return { error: NEED[found.need][0], status: NEED[found.need][1] };
  if (!found.state.open && !visitor.staff) return { error: "This hasn't opened yet.", status: 409 };
  const player = roomPlayer(found.state.source, { startAt: found.state.startAt, captions: found.item.config?.captionsOn === true });
  return { player: { ...player, ...(player.type === "video" ? { tracks: found.captions.map((c) => ({ id: c.id, language: c.language || "" })) } : {}) } };
}

// Opens the payment page for one room or film: { url }, or { error, status }.
export async function buyRoom(visitor, { roomId, kind, shown }, baseUrl) {
  const found = (await loadWatch(visitor)).openable.get(String(roomId || ""));
  if (!found) return { error: "This isn't open any more.", status: 404 };
  return startRoomPurchase({ visitor, found, kind: kind === "rent" ? "rent" : "buy", shown, baseUrl });
}

// Registers for a webinar, or gives the place back.
export async function changeRegistration(visitor, id, action) {
  const { sb, emails, email } = visitor;
  if (!emails.length) return { error: NEED.sign_in[0], status: 401 };
  const found = (await loadWatch(visitor)).openable.get(String(id || ""));
  if (!found || found.item.module !== "webinar") return { error: "This webinar isn't open for registration.", status: 404 };
  if (action === "leave") {
    await rows(sb.from("room_places").delete().eq("room_id", found.item.id).in("email", emails).select("id"), "leave");
    return { registered: false };
  }
  if (found.need && found.need !== "register") return { error: NEED[found.need][0], status: NEED[found.need][1] };
  const result = await rows(sb.rpc("take_room_place", { p_room: found.item.id, p_email: email, p_name: visitor.name }), "register");
  if (result.error) return { error: result.error === "full" ? "This webinar is full." : "Registration is closed.", status: 409 };
  return { registered: true };
}

// What a member can watch because they hold a ticket: [{ item, state, need, eventId, eventName }]. `of` narrows it to one room's events.
export async function ticketItems(email, { of = null } = {}) {
  const sb = adminClient();
  if (!sb || !email) return [];
  let held = (await rows(sb.rpc("events_of_guest", { p_email: email }), "events")).map((e) => e.event_id);
  if (of) {
    const ids = eventIdsOf(of.config);
    if (of.config?.parentSessionId) ids.push(...(await rows(sb.from("conference_records").select("config").eq("id", of.config.parentSessionId).eq("module", "session").is("deleted_at", null), "session")).flatMap((s) => eventIdsOf(s.config)));
    held = held.filter((id) => ids.includes(id));
  }
  const out = [];
  for (const id of held.slice(0, 20)) {
    const event = await eventById(sb, id);
    if (!event) continue;
    const { openable } = await loadWatch({ sb, event, emails: [email], email, guest: true, staff: false, name: "" });
    out.push(...[...openable.values()].filter((o) => !o.owned && (!o.need || o.need === "register")).map((o) => ({ ...o, eventId: id, eventName: event.name || "" })));
  }
  return out;
}

// Who gets a room in a breakout round: the people signed up for its session, or everyone with a ticket when nobody signed up.
export async function roundRoster(sb, session) {
  const signed = await rows(selectAll(() => sb.from("session_places").select("email,name").eq("session_id", session.id).eq("status", "going").order("email")), "roster");
  if (signed.length) return { from: "session", people: signed };
  const eventId = session.config?.eventId;
  const guests = eventId ? await rows(selectAll(() => sb.rpc("event_attendee_list", { p_event: eventId })), "roster") : [];
  return { from: "event", people: guests };
}
