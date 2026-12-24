import { createHash } from "node:crypto";

import { eventGate } from "@/lib/events/page_access/server";
import { callerKey } from "@/lib/messaging/public";
import { adminClient } from "@/lib/supabase/admin";

import { eventById, records, rows } from "./db.js";
import { boothsAt } from "./partner_server.js";
import { expoPageOf, standsOf } from "./stands.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Whether this visitor may see an event's sponsors and expo page.
export async function expoVisitor(request, eventId) {
  const sb = adminClient();
  const gate = await eventGate(request, eventId);
  if (!sb || !gate.found) return { found: false };
  const event = await eventById(sb, eventId);
  if (!event) return { found: false };
  const staff = gate.via === "staff";
  const page = expoPageOf(event);
  if (!staff && (gate.draft || !page.published)) return { found: false };
  return { sb, found: true, open: gate.open, staff, event, page };
}

export async function loadStands({ sb, event }) {
  const ids = (Array.isArray(event.metadata?.sponsorIds) ? event.metadata.sponsorIds : []).filter((id) => UUID.test(id));
  const [sponsors, exhibitors, rooms, packages, assignments] = await Promise.all([
    ids.length ? records(sb, event.project_id, "sponsor", (q) => q.in("id", ids)) : [],
    records(sb, event.project_id, "exhibitor", (q) => q.eq("config->>eventId", event.id)),
    records(sb, event.project_id, "sponsor_room", (q) => q.eq("config->>eventId", event.id).eq("status", "Live")),
    records(sb, event.project_id, "package"), boothsAt(sb, event.id),
  ]);
  return standsOf({ event, sponsors, exhibitors, rooms, packages, assignments });
}

// A stand on this event's page that can take visits and details, or null.
export async function openStand(visitor, id) {
  if (!UUID.test(String(id || ""))) return null;
  const stand = (await loadStands(visitor)).find((s) => s.id === id);
  return stand && !stand.plain ? stand : null;
}

// One visit per person per day. The person is a hash that changes daily, so visits can't be tied to anyone.
export async function countVisit(visitor, stand, request) {
  const day = new Date().toISOString().slice(0, 10);
  const who = createHash("sha256").update(`${day}|${stand.id}|${callerKey(request)}|${request.headers.get("user-agent") || ""}`).digest("hex").slice(0, 32);
  await rows(visitor.sb.from("partner_visits").upsert({ record_id: stand.id, project_id: visitor.event.project_id, event_id: visitor.event.id, day, visitor: who }, { onConflict: "record_id,day,visitor", ignoreDuplicates: true }), "visit");
}
