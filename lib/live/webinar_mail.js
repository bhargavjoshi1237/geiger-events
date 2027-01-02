import { eventById, recordById, rows } from "@/lib/conference/db";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { adminClient } from "@/lib/supabase/admin";

import { purchaseCheck } from "./room_sales_server.js";
import { memberCheck } from "./watch_server.js";
import { webinarContent, webinarSkip } from "./webinar_content.js";

const lower = (v) => String(v || "").trim().toLowerCase();

// Puts webinar emails that are due in the message queue. The queue sends them, checks for unsubscribes and keeps the record.
export async function runWebinarMail({ request = null, now = new Date(), budgetMs = 20_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const baseUrl = guestBaseUrl(request);
  let queued = 0;
  let failed = 0;
  for (const { room_id: roomId, step } of await rows(sb.rpc("webinars_to_mail"), "webinars")) {
    if (Date.now() > until) break;
    // One webinar that can't be read shouldn't hold back the others.
    try {
      const room = await recordById(sb, roomId, "webinar");
      const event = room && (await eventById(sb, room.config?.eventId));
      if (!event || event.project_id !== room.project_id) continue;
      const content = webinarContent(step, { room, event, baseUrl, now: now.getTime() });
      if (content) queued += Number(await rows(sb.rpc("queue_webinar_mail", { p_room: room.id, p_step: step, p_content: content }), "queue")) || 0;
    } catch (error) {
      failed += 1;
      console.error("[webinar.mail]", roomId, step, error);
    }
  }
  return failed ? { ok: false, error: `${failed} webinars couldn't be read.`, queued } : { queued };
}

// For each webinar email about to leave: "" or why it shouldn't. Map of message id to reason.
export async function webinarChecks(sb, sends, events, now = Date.now()) {
  const mine = sends.filter((m) => m.source === "webinar");
  const [rooms, people] = await Promise.all([
    rows(sb.from("conference_records").select("id,project_id,module,name,status,config,starts_at,ends_at").eq("module", "webinar").in("id", [...new Set(mine.map((m) => m.source_id))]).is("deleted_at", null), "webinars"),
    rows(sb.rpc("webinar_mail_people", { p_sends: mine.map((m) => m.id) }), "places"),
  ]);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const personOf = new Map(people.map((x) => [x.send_id, x]));
  const out = new Map();
  for (const m of mine) {
    const room = roomById.get(m.source_id);
    const event = events.get(m.event_id);
    const ask = (member) => webinarSkip(m.step, { room, event, person: personOf.get(m.id) || null, member, now });
    let reason = ask(false);
    // Memberships and purchases are only looked up for someone who has no other way in.
    if (reason === "no_ticket") reason = ask((await memberCheck(sb, event, [lower(m.address)]))(room) || Boolean((await purchaseCheck(sb, event.project_id, [lower(m.address)]))(room)));
    out.set(m.id, reason);
  }
  return out;
}
