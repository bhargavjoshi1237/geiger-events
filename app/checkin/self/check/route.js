import { liveCodeKey, scanProblem } from "@/lib/checkin/live_code_server";
import { POSTER_PURPOSE, TICKET_NUMBER, cleanNumber, selfAnswer } from "@/lib/checkin/self_checkin";
import { readSignedId } from "@/lib/events/page_access/signed_id";
import { allowHit } from "@/lib/messaging/public";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { UUID_RE, json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";
import { limitKey } from "@/lib/visits/limit_key";

const refuse = (reason, status = 200) => json({ ok: false, reason }, status);

// GET ?k=<poster code>: what the guest's page shows before they check in.
export async function GET(request) {
  const eventId = readSignedId(POSTER_PURPOSE, new URL(request.url).searchParams.get("k"));
  if (!eventId) return refuse("poster");
  const sb = adminClient();
  if (!sb) return refuse("failed", 503);
  if (!(await allowHit(sb, limitKey("self-page", callerKey(request)), 600, 600))) return refuse("busy", 429);
  const [event, rules, day] = await Promise.all([
    sb.from("events").select("name,venue,address,city,event_time").eq("id", eventId).is("deleted_at", null).maybeSingle(),
    sb.rpc("door_rules", { p_event: eventId }),
    sb.rpc("door_day", { p_event: eventId }),
  ]);
  for (const { error } of [event, rules, day]) if (error) console.error("[checkin.self.page]", error.message);
  if (event.error || rules.error || day.error) return refuse("failed", 503);
  if (!event.data || !rules.data) return refuse("not_found");
  const { self, checkId } = rules.data;
  const closed = !self?.on ? "self_off" : checkId ? "check_id" : day.data === "open" ? null : day.data;
  const e = event.data;
  return json({
    ok: true,
    closed,
    requireQr: self?.requireQr !== false || rules.data.live === true,
    live: rules.data.live === true,
    details: self?.confirmScreen !== false,
    event: { name: e.name || "", venue: e.venue || "", address: [e.address, e.city].filter(Boolean).join(", "), time: e.event_time || "" },
  });
}

// POST { k, ticket, code } or { k, number, email }: a guest checks in with their own ticket; `code` is the whole text of its QR code. `client` makes a second tap safe.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const eventId = readSignedId(POSTER_PURPOSE, body?.k);
  if (!eventId) return refuse("poster");
  const ticket = UUID_RE.test(String(body.ticket || "")) ? body.ticket : null;
  const number = ticket ? "" : cleanNumber(body.number);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
  if (!ticket && !TICKET_NUMBER.test(number)) return refuse("not_found");

  const sb = adminClient();
  if (!sb) return refuse("failed", 503);
  const caller = callerKey(request);
  // Many guests share the venue's Wi-Fi, so a full code, which can't be guessed, has a wide limit. A short number with an email can be guessed.
  const allowed = ticket
    ? await allowHit(sb, limitKey("self-code", caller), 600, 600)
    : (await underLimit(sb, `self-number:${eventId}:${number}`, 8, 900)) && (await underLimit(sb, limitKey("self-number", caller), 60, 900));
  if (!allowed) return refuse("busy", 429);

  try {
    // With refreshing codes, a number or a copied code isn't enough. An RSVP's code never refreshes, so it stays good.
    if (!ticket) {
      if (await liveCodeKey(sb, eventId)) return refuse("live_code");
    } else {
      const { data: order, error: failed } = await sb.from("event_orders").select("id").eq("id", ticket).eq("event_id", eventId).maybeSingle();
      if (failed) throw new Error(failed.message);
      if (await scanProblem(sb, { eventId, orderId: order?.id, text: String(body.code || ticket).slice(0, 400) })) return refuse("live_code");
    }
  } catch (e) {
    console.error("[checkin.self.code]", e);
    return refuse("failed", 503);
  }

  const { data, error } = await sb.rpc("self_checkin", {
    p_event: eventId,
    p_ticket: ticket,
    p_number: number,
    p_email: email,
    p_client: UUID_RE.test(String(body.client || "")) ? body.client : null,
  });
  if (error) {
    console.error("[checkin.self]", error.message);
    return refuse("failed", 503);
  }
  return json(selfAnswer(data));
}
