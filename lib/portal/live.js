import { rows } from "@/lib/conference/db";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";
import { loadMemberGrants } from "@/lib/portal/grants";
import { listMemberWatchlist } from "@/lib/portal/watch";
import { resolveItemGrant } from "@/lib/live/access";
import { presenceStatsByRoom } from "@/lib/live/presence";
import { purchaseLabel, purchasedItems } from "@/lib/live/room_sales_server";
import { eventIdsOf, guestText, itemState, needOf, roomPlayer } from "@/lib/live/rooms";
import { ticketItems } from "@/lib/live/watch_server";

const ROOM_MODULES = ["room", "webinar", "breakout"];
const asObject = (v) => (v && typeof v === "object" ? v : {});

// One room as the members' portal and the app read it. The address is only filled in while the room is open.
const shape = (item, state, { need = "", eventId = "", eventName = "", planName = "", expiresAt = null }) => {
  const source = state.open && !need ? state.source || "" : "";
  return {
    id: item.id, kind: item.module, name: item.name || "Untitled room", state: state.state, openNow: state.open && !need, startsAt: item.starts_at, endsAt: item.ends_at, secondsUntilStart: state.secondsUntilStart ?? null,
    joinUrl: source, watchUrl: source, player: roomPlayer(source), description: guestText(item), parentSessionId: asObject(item.config).parentSessionId || "", eventName, planName, expiresAt, liveNow: 0,
    needsRegistration: need === "register", page: eventId ? `/e/${eventId}/watch?room=${item.id}` : "",
  };
};

// Rooms opened by a membership.
async function membershipRooms(sb, email) {
  const prepared = await loadMemberGrants(sb, email);
  if (!prepared) return [];
  const { projectIds, planExpiry, planName, planIdsByProject, grants, events } = prepared;
  const [items, places] = await Promise.all([
    rows(selectAll(() => sb.from("conference_records").select("id, module, name, status, cover_url, config, project_id, starts_at, ends_at").in("project_id", projectIds).in("module", ROOM_MODULES).is("deleted_at", null).order("id")), "rooms"),
    rows(sb.from("room_places").select("room_id,round_id").in("project_id", projectIds).eq("email", email.trim().toLowerCase()), "places"),
  ]);
  const breakouts = items.filter((i) => i.module === "breakout");
  const filled = breakouts.length ? new Set((await Promise.all(projectIds.map((p) => rows(sb.rpc("room_figures", { p_project: p }), "figures")))).flat().filter((f) => Number(f.places) > 0).map((f) => f.room_id)) : new Set();
  const placedRounds = new Set(breakouts.filter((b) => filled.has(b.id)).map((b) => asObject(b.config).parentSessionId));
  const out = [];
  for (const item of items) {
    const config = asObject(item.config);
    const eventIds = eventIdsOf(config);
    const grant = resolveItemGrant({ access: config.access, eventIds, projectId: item.project_id, grants, planIdsByProject, planExpiry, planName, events });
    if (!grant.granted || (grant.expiresAt && new Date(grant.expiresAt).getTime() <= Date.now())) continue;
    const state = itemState(item);
    if (!state || state.state === "Replay") continue;
    const mine = places.some((p) => p.room_id === item.id);
    // Once a round has its people in rooms, each sees only their own.
    if (item.module === "breakout" && placedRounds.has(config.parentSessionId) && !mine) continue;
    const need = item.module === "webinar" && config.requiresRegistration !== false && !mine ? "register" : "";
    // Registering happens on the event's Watch page; a webinar without an event has none, so it just opens.
    out.push(shape(item, state, { need: eventIds.length ? need : "", eventId: eventIds[0] || "", eventName: eventIds.map((id) => events[id]?.name).filter(Boolean)[0] || "", planName: grant.via, expiresAt: grant.expiresAt }));
  }
  return out;
}

// Rooms bought or rented on their own.
async function boughtRooms(sb, address, only = "") {
  const email = address.trim().toLowerCase();
  const held = (await purchasedItems(sb, email, { only })).filter((b) => ROOM_MODULES.includes(b.item.module) && b.state.state !== "Replay");
  if (!held.length) return [];
  const places = await rows(sb.from("room_places").select("room_id").eq("email", email).in("room_id", held.map((b) => b.item.id)), "places");
  return held.map(({ item, state, purchase, eventId, eventName }) => {
    const need = needOf(item, { signedIn: true, bought: true, registered: places.some((p) => p.room_id === item.id) });
    return shape(item, state, { need: eventId ? need : "", eventId, eventName, planName: purchaseLabel(purchase), expiresAt: purchase.expires_at });
  });
}

export async function listMemberRooms(email) {
  const sb = adminClient();
  if (!sb || !email) return [];
  try {
    const [byPlan, byTicket, bought] = await Promise.all([membershipRooms(sb, email), ticketItems(email), boughtRooms(sb, email)]);
    const held = new Set(byPlan.map((r) => r.id));
    const all = [...byPlan, ...byTicket.filter((t) => ROOM_MODULES.includes(t.item.module) && t.state.state !== "Replay" && !held.has(t.item.id)).map((t) => shape(t.item, t.state, { ...t, planName: "Your ticket" }))];
    for (const room of bought) if (!all.some((r) => r.id === room.id)) all.push(room);
    const stats = await presenceStatsByRoom(all.map((r) => r.id));
    for (const room of all) room.liveNow = stats[room.id]?.liveNow || 0;
    return all.sort((a, b) => String(a.startsAt || "9").localeCompare(String(b.startsAt || "9")) || a.name.localeCompare(b.name));
  } catch (error) {
    console.error("[portal.live.list]", error);
    return [];
  }
}

export async function getMemberRoom(email, roomId) {
  if (!roomId) return null;
  const rooms = await listMemberRooms(email);
  return rooms.find((r) => r.id === roomId) || null;
}

// Whether this member may count as watching a room or film. Looks at that one item, because every open player asks each half minute.
export async function getMemberPlayable(email, id) {
  const sb = adminClient();
  if (!sb || !id || !email) return null;
  try {
    const [item] = await rows(sb.from("conference_records").select("id, module, name, status, config, project_id, starts_at, ends_at").eq("id", id).in("module", [...ROOM_MODULES, "simulive", "recording"]).is("deleted_at", null), "room");
    if (!item) return null;
    const byTicket = (await ticketItems(email, { of: item })).find((t) => t.item.id === id && !t.need && t.state.open);
    if (byTicket) return { id };
    if (!ROOM_MODULES.includes(item.module) || itemState(item)?.state === "Replay") return (await listMemberWatchlist(email, { tickets: false, only: id })).find((i) => i.id === id) || null;
    const opens = (r) => r.id === id && r.openNow;
    return (await boughtRooms(sb, email, id)).find(opens) || (await membershipRooms(sb, email)).find(opens) || null;
  } catch (error) {
    console.error("[portal.live.playable]", error);
    return null;
  }
}

// The clock and messages of a breakout round, for someone who has a room in it.
export async function getRoundState(email, sessionId) {
  const sb = adminClient();
  if (!sb || !sessionId || !email) return null;
  try {
    const inRound = (list) => list.some((config) => asObject(config).parentSessionId === sessionId);
    if (!inRound((await ticketItems(email, { of: { config: { parentSessionId: sessionId } } })).map((t) => t.item.config)) && !inRound(await membershipRooms(sb, email))) return null;
    const [session] = await rows(sb.from("conference_records").select("id, config").eq("id", sessionId).eq("module", "session").is("deleted_at", null), "round");
    if (!session) return null;
    const { timerEndsAt, broadcasts } = asObject(session.config);
    return { id: session.id, config: { timerEndsAt: timerEndsAt || "", broadcasts: Array.isArray(broadcasts) ? broadcasts : [] } };
  } catch (error) {
    console.error("[portal.live.round]", error);
    return null;
  }
}
