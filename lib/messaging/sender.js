import { isHeld } from "@/lib/campaigns/sending";
import { loadConnection, noteConnection } from "@/lib/connections/store";
import { sendNotificationEmail } from "@/lib/email/notifications";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { sendPushMessage } from "@/lib/push/server/message";
import { adminClient } from "@/lib/supabase/admin";

import { composeMessage } from "./compose.js";
import { loadContext } from "./context.js";
import { fromHeader, unsubscribeHeaders } from "./links.js";
import { afterSend } from "./rules.js";
import { sendTwilio } from "./twilio.js";

const BATCH = 50;
const AT_ONCE = 5;
// The switch in Settings → Notifications each source answers to.
const SWITCHES = { campaign: "campaign_broadcast", sequence: "drip_sequence", announcement: "portal_announcement" };
const WEBINAR_SWITCHES = { registered: "webinar_registered", reminder: "session_reminder", replay: "recording_available" };
const switchOf = (row) => (row.source === "webinar" ? WEBINAR_SWITCHES[row.step] : SWITCHES[row.source]) || null;

async function deliver(sb, row, message, { connections, baseUrl }) {
  if (message.push) return sendPushMessage({ projectId: row.project_id, eventId: row.event_id, email: row.address, title: message.push.title, body: message.push.body, key: row.id });
  if (message.text) {
    if (!connections.has(row.project_id)) connections.set(row.project_id, loadConnection(sb, row.project_id, "twilio").catch((e) => ({ failed: e.message })));
    const connection = await connections.get(row.project_id);
    if (!connection || connection.failed) {
      if (connection?.failed) console.error("[messaging.twilio]", connection.failed);
      return { ok: false, permanent: true, error: connection ? "Couldn't open the Twilio credentials." : "No Twilio account is connected." };
    }
    const result = await sendTwilio({ connection, channel: row.channel, to: row.address, ...message.text, statusUrl: `${baseUrl}/e/m/twilio/status?p=${row.project_id}` });
    if (result.status === 401) await noteConnection(sb, row.project_id, "twilio", { ok: false, error: result.error });
    if (result.optedOut) await sb.rpc("message_opt_out", { p_send: row.id, p_reason: "stopped" });
    return result;
  }
  const { subject, html, urls, sender } = message.email;
  const result = await sendNotificationEmail({
    projectId: row.project_id,
    notification: switchOf(row),
    template: `events.${switchOf(row) || `${row.source}_message`}`,
    to: row.address,
    subject,
    html,
    from: fromHeader(sender.name),
    replyTo: sender.replyTo,
    headers: unsubscribeHeaders(urls),
    idempotencyKey: `message:${row.id}`,
  });
  return result.skipped ? { ok: false, skip: "Switched off in Settings → Notifications" } : result;
}

async function finish(sb, row, outcome) {
  const { error } = await sb
    .from("message_sends")
    .update({ ...outcome, lease_until: null, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("status", "sending");
  if (error) console.error("[messaging.record]", error.message);
  return outcome.status;
}

// Puts bulk messages back untouched while bulk sending is off; they're looked at again in an hour.
async function putBack(sb, rows) {
  const later = new Date(Date.now() + 3_600_000).toISOString();
  for (const row of rows) await finish(sb, row, { status: "queued", attempts: Math.max(0, row.attempts - 1), send_after: later });
}

// Sends whatever is due on every channel. Safe to call from several places at once: each row is claimed by one of them.
export async function runMessages({ request = null, budgetMs = 40_000, now } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  const counts = { sent: 0, skipped: 0, queued: 0, failed: 0 };
  const connections = new Map();
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const { data: claimed, error } = await sb.rpc("claim_messages", { p_limit: BATCH });
    if (error) {
      console.error("[messaging.claim]", error.message);
      return { ok: false, error: "Couldn't read the message queue.", ...counts };
    }
    if (!claimed?.length) break;
    await putBack(sb, claimed.filter((row) => isHeld(row.source)));
    const rows = claimed.filter((row) => !isHeld(row.source));
    if (!rows.length) continue;

    const ready = [];
    try {
      const context = await loadContext(sb, rows);
      const links = {};
      for (const row of rows) {
        let message;
        try {
          message = composeMessage(row, context, { baseUrl, now: now || new Date() });
        } catch (e) {
          console.error("[messaging.compose]", row.id, e);
          message = { broken: "The message couldn't be put together." };
        }
        if (message.email?.links.length) links[row.id] = message.email.links;
        ready.push([row, message]);
      }
      if (Object.keys(links).length) {
        const { error: linkError } = await sb.rpc("set_message_links", { p_links: links });
        if (linkError) throw new Error(linkError.message);
      }
    } catch (e) {
      // Nothing has left yet; the lease runs out and the rows are picked up again.
      console.error("[messaging.load]", e);
      return { ok: false, error: "Couldn't load the messages.", ...counts };
    }

    const work = async () => {
      for (let item = ready.shift(); item; item = ready.shift()) {
        const [row, message] = item;
        let result;
        if (message.skip) result = { ok: false, skip: message.skip };
        else if (message.broken) result = { ok: false, permanent: true, error: message.broken };
        else {
          try {
            result = await deliver(sb, row, message, { connections, baseUrl });
          } catch (e) {
            console.error("[messaging.send]", row.channel, e);
            result = { ok: false, uncertain: true, error: e?.message };
          }
        }
        counts[await finish(sb, row, afterSend(result, { attempts: row.attempts, channel: row.channel }))] += 1;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    if (claimed.length < BATCH) break;
  }
  return { ok: true, ...counts };
}
