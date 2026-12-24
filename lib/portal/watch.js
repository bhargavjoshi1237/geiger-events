import { rows } from "@/lib/conference/db";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";
import { loadMemberGrants } from "@/lib/portal/grants";
import { resolveItemGrant } from "@/lib/live/access";
import { eventIdsOf, itemState, roomPlayer } from "@/lib/live/rooms";
import { ticketItems } from "@/lib/live/watch_server";

const LIBRARY_MODULES = ["recording", "simulive"];
const asObject = (v) => (v && typeof v === "object" ? v : {});

const shape = (item, state, { eventName = "", planName = "", expiresAt = null }) => {
  const config = asObject(item.config);
  return {
    id: item.id, kind: item.module, name: item.name || "Untitled recording", videoUrl: state.source, player: roomPlayer(state.source, { startAt: state.startAt, captions: config.captionsOn === true }), live: state.state === "Live", thumbnailUrl: item.cover_url || "",
    session: config.session ?? "", speaker: config.speaker ?? "", duration: config.duration ?? "", recordedAt: config.recordedAt ?? "", premiereAt: item.starts_at || "", description: config.description ?? "", tags: Array.isArray(config.tags) ? config.tags : [], eventName, planName, expiresAt,
  };
};

async function membershipFilms(sb, email) {
  const prepared = await loadMemberGrants(sb, email);
  if (!prepared) return [];
  const { grants, planIdsByProject, planExpiry, planName, events, projectIds } = prepared;
  const items = await rows(selectAll(() => sb.from("conference_records").select("id, module, name, status, cover_url, config, project_id, starts_at, created_at").in("project_id", projectIds).in("module", LIBRARY_MODULES).is("deleted_at", null).order("created_at", { ascending: false }).order("id")), "films");
  const out = [];
  for (const item of items) {
    const config = asObject(item.config);
    const state = itemState(item);
    if (!state?.open) continue;
    const eventIds = eventIdsOf(config);
    const grant = resolveItemGrant({ access: config.access, eventIds, projectId: item.project_id, grants, planIdsByProject, planExpiry, planName, events });
    if (!grant.granted || (grant.expiresAt && new Date(grant.expiresAt).getTime() <= Date.now())) continue;
    out.push(shape(item, state, { eventName: eventIds.map((id) => events[id]?.name).filter(Boolean)[0] || "", planName: grant.via, expiresAt: grant.expiresAt }));
  }
  return out;
}

// Everything a member can watch right now, through a membership or a ticket.
export async function listMemberWatchlist(email, { tickets = true } = {}) {
  const sb = adminClient();
  if (!sb || !email) return [];
  try {
    const [byPlan, byTicket] = await Promise.all([membershipFilms(sb, email), tickets ? ticketItems(email) : []]);
    const held = new Set(byPlan.map((i) => i.id));
    return [...byPlan, ...byTicket.filter((t) => LIBRARY_MODULES.includes(t.item.module) && !t.need && t.state.open && !held.has(t.item.id)).map((t) => shape(t.item, t.state, { eventName: t.eventName, planName: "Your ticket" }))];
  } catch (error) {
    console.error("[portal.watch.library]", error);
    return [];
  }
}
