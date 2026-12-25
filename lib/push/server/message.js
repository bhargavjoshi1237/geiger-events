import { enqueue, pushDb } from "./store.js";

// One notification with its own words for the person behind an email address: { ok } or { skip: "no_device" }.
// The push queue delivers it; quiet hours and the person's own switches still apply there.
export async function sendPushMessage({ projectId, eventId = null, email, title, body, key }) {
  const db = pushDb();
  if (!db) return { ok: false, permanent: true, error: "Push notifications aren't set up on this server." };
  const { data: memberIds, error } = await db.rpc("member_ids_for_emails", { p_emails: [email] });
  if (error) return { ok: false, error: error.message };
  if (!memberIds?.length) return { ok: false, skip: "no_device" };
  const { count, error: deviceError } = await db.from("devices").select("id", { count: "exact", head: true }).in("member_id", memberIds).is("deleted_at", null);
  if (deviceError) return { ok: false, error: deviceError.message };
  if (!count) return { ok: false, skip: "no_device" };
  try {
    // Already queued counts as done: the key makes a repeat a no-op.
    await enqueue({ projectId, eventId, type: "announcement", memberIds, ref: { title, body, messageId: key }, dedupe: `message:${key}`, strict: true });
  } catch (e) {
    return { ok: false, error: e.message };
  }
  return { ok: true };
}
