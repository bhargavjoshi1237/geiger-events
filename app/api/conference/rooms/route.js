import { mergeConfig, rows } from "@/lib/conference/db";
import { assignAttendees } from "@/lib/live/assign";
import { roundRoster } from "@/lib/live/watch_server";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

const refuse = (message) => new ApiError("invalid_request", 400, message);

// POST { id: sessionId, action: "assign", mode } | { action: "clear" } | { action: "clock", minutes } | { action: "say", text }: one breakout round.
// POST { id: webinarId, action: "remove", email }: takes someone off a webinar's list.
export async function POST(request) {
  const body = await readJson(request);
  let record = null;
  const project = async (sb) => {
    [record] = await rows(sb.from("conference_records").select("id,project_id,module,name,config").eq("id", requireUuid(body.id, "room")).in("module", ["session", "webinar"]).is("deleted_at", null), "room");
    if (!record) throw new ApiError("not_found", 404, "That room wasn't found. Save it first.");
    return record.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb }) => {
    if (record.module === "webinar") {
      if (body.action !== "remove") throw refuse("Unknown action.");
      await rows(sb.from("room_places").delete().eq("room_id", record.id).eq("email", String(body.email || "").trim().toLowerCase()).select("id"), "remove");
      return { ok: true };
    }
    if (body.action === "clear") {
      await rows(sb.rpc("set_round_places", { p_round: record.id, p_people: [] }), "clear");
      return { ok: true };
    }
    if (body.action === "clock") {
      const minutes = Number(body.minutes) || 0;
      if (minutes < 0 || minutes > 480) throw refuse("Choose up to 8 hours.");
      const saved = await mergeConfig(sb, record.id, "session", { timerEndsAt: minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : "" });
      return { config: { timerEndsAt: saved?.config?.timerEndsAt || "" } };
    }
    if (body.action === "say") {
      const text = String(body.text || "").trim().slice(0, 1000);
      if (!text) throw refuse("Write a message first.");
      await mergeConfig(sb, record.id, "session", (c) => ({ broadcasts: [...(Array.isArray(c.broadcasts) ? c.broadcasts : []), { id: crypto.randomUUID(), body: text, at: new Date().toISOString() }].slice(-50) }));
      return { ok: true };
    }
    if (body.action !== "assign") throw refuse("Unknown action.");
    const rooms = await rows(sb.from("conference_records").select("id,name,config").eq("project_id", record.project_id).eq("module", "breakout").eq("config->>parentSessionId", record.id).in("status", ["Open", "In progress", "Full"]).is("deleted_at", null).order("name").order("id"), "rooms");
    if (!rooms.length) throw refuse("Set at least one of these rooms to Open first.");
    const { people, from } = await roundRoster(sb, record);
    if (!people.length) throw refuse(record.config?.eventId ? "Nobody has signed up for this session or bought a ticket yet." : "Link the session to an event in Agenda Builder first.");
    const names = new Map(people.map((p) => [p.email, p.name || ""]));
    // No capacity means there's no limit.
    const placed = assignAttendees([...names.keys()], rooms.map((r) => ({ id: r.id, capacity: Number(r.config?.capacity) || Number.MAX_SAFE_INTEGER })), { mode: body.mode === "sequential" ? "sequential" : "balanced" });
    const list = rooms.flatMap((r) => placed[r.id].map((email) => ({ room: r.id, email, name: names.get(email) })));
    const count = await rows(sb.rpc("set_round_places", { p_round: record.id, p_people: list }), "assign");
    return { placed: Number(count) || 0, total: names.size, from, left: placed.__unassigned.slice(0, 20).map((email) => names.get(email) || email), leftCount: placed.__unassigned.length };
  });
}
