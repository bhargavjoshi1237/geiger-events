// The timing and retry rules of the message queue. Pure.

export const MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;

// How late a message may still go out. A newsletter can wait; "your order is in" from last week can't.
export const LATE_LIMIT_MS = { campaign: Infinity, sequence: 72 * HOUR, workflow: 48 * HOUR, announcement: 48 * HOUR, follow: 72 * HOUR };

export const isTooLate = (row, now = new Date()) =>
  row.attempts <= 1 && now.getTime() - new Date(row.send_after).getTime() > (LATE_LIMIT_MS[row.source] ?? 48 * HOUR);

// What the row becomes after a try. Only email may be repeated, because only email carries an idempotency key.
export function afterSend(result, { attempts = 1, channel = "email", now = new Date() } = {}) {
  if (result.ok) return { status: "sent", reason: null, sent_at: now.toISOString(), provider_id: result.providerId || result.id || null };
  if (result.skip) return { status: "skipped", reason: result.skip };
  const reason = String(result.error || "The send failed.").slice(0, 300);
  const canRepeat = result.permanent !== true && (channel === "email" || channel === "push" || result.uncertain !== true);
  if (!canRepeat || attempts >= MAX_ATTEMPTS) return { status: "failed", reason };
  return { status: "queued", reason, send_after: new Date(now.getTime() + 2 ** attempts * 60_000).toISOString() };
}

// FNV-1a: the same person always lands in the same half of a test.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// "A" or "B" for one address; `split` is the share of people who get A.
export function abVariant(campaignId, address, split = 50) {
  const share = Math.min(95, Math.max(5, Number(split) || 50));
  return hash(`${campaignId}:${address}`) % 100 < share ? "A" : "B";
}

// Version B only changes what the organiser filled in.
export function variantContent(content, ab, variant) {
  if (variant !== "B" || !ab?.enabled) return content || {};
  const b = ab.variantB || {};
  const next = { ...content };
  if (String(b.subject || "").trim()) next.subject = b.subject;
  if (String(b.body || "").trim()) Object.assign(next, { body: b.body, blocks: [] });
  return next;
}

// Which version did better, once both have been sent. Null while there is nothing to compare.
export function abWinner(rows, metric = "opens") {
  const field = metric === "clicks" ? "clicked" : "opened";
  const rate = (r) => (r && r.sent ? r[field] / r.sent : 0);
  const [a, b] = ["A", "B"].map((v) => rows.find((r) => r.variant === v));
  if (!a?.sent || !b?.sent || rate(a) === rate(b)) return null;
  return rate(a) > rate(b) ? "A" : "B";
}

// When a campaign should go out: now, at an instant, or a set time before or after its event starts.
export function scheduleTime(schedule, eventStart) {
  const mode = schedule?.mode || "now";
  if (mode === "at") {
    const at = new Date(schedule.at || NaN);
    return Number.isNaN(at.getTime()) ? null : at;
  }
  if (mode === "before_event" || mode === "after_event") {
    const minutes = Math.round(Number(schedule.minutes));
    if (!eventStart || !Number.isFinite(minutes) || minutes < 0) return null;
    return new Date(eventStart.getTime() + (mode === "after_event" ? 1 : -1) * minutes * 60_000);
  }
  return null;
}

// What the scheduler should do with a scheduled campaign: "wait", "start", or { stop: why }.
export function scheduleVerdict({ schedule, scheduledAt, event, eventStart, now = new Date() }) {
  const mode = schedule?.mode || "at";
  const tied = mode === "before_event" || mode === "after_event";
  if (tied) {
    if (!event || event.deleted_at) return { stop: "The event was deleted, so this wasn't sent." };
    if (event.status === "Cancelled") return { stop: "The event was cancelled, so this wasn't sent." };
    if (!eventStart) return { stop: "The event has no date, so there is no time to send this." };
  }
  const at = tied ? scheduleTime(schedule, eventStart) : new Date(scheduledAt || NaN);
  if (!at || Number.isNaN(at.getTime())) return { stop: "This has no send time." };
  if (at > now) return { wait: at };
  if (mode === "before_event" && eventStart <= now) return { stop: "The event had already started, so this reminder wasn't sent." };
  if (now - at > 48 * HOUR) return { stop: "Its send time passed more than two days ago, so it was held back. Send it yourself if it still makes sense." };
  return { start: at };
}
