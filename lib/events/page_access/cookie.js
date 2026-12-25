import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// The cookie a visitor gets for one locked event: ev1.<payload>.<signature>. It names the event, how they got in and when it
// ends, and carries the lock's fingerprint, so a changed password or a switch to private ends it at once.
const PREFIX = "ev1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const UNLOCK_TTL_MS = { password: 12 * 3_600_000, invite: 30 * 86_400_000 };

export function pageSecret(env = process.env) {
  const secret = env.EVENT_ACCESS_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || env.CRON_SECRET;
  if (!secret) throw new Error("No secret is configured for event access.");
  return createHash("sha256").update(`event-access:${secret}`).digest();
}

export const unlockCookieName = (eventId) => `gev_${String(eventId).replace(/-/g, "").toLowerCase()}`;

const sign = (body, key) => createHmac("sha256", key).update(`${PREFIX}.${body}`).digest("base64url");

// `via` is "password" or "invite"; an invitation is checked against its row again on every visit.
export function signUnlock({ eventId, via, inviteId = null, fingerprint, expiresAt }, key = pageSecret()) {
  const body = Buffer.from(JSON.stringify({ e: eventId.toLowerCase(), v: via, i: inviteId, f: String(fingerprint).slice(0, 32), x: Math.floor(expiresAt / 1000) })).toString("base64url");
  return `${PREFIX}.${body}.${sign(body, key)}`;
}

// { via, inviteId, fingerprint, expiresAt } when the cookie is genuine, unexpired and for this event; null otherwise.
export function readUnlock(value, eventId, { now = Date.now(), key = pageSecret() } = {}) {
  const [prefix, body, signature, ...rest] = String(value ?? "").split(".");
  if (prefix !== PREFIX || !body || !signature || rest.length || !UUID.test(String(eventId))) return null;
  const expected = Buffer.from(sign(body, key));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (data?.e !== String(eventId).toLowerCase() || !(data.x * 1000 > now) || !UNLOCK_TTL_MS[data.v]) return null;
  if (data.v === "invite" && !UUID.test(String(data.i))) return null;
  return { via: data.v, inviteId: data.i || null, fingerprint: data.f, expiresAt: data.x * 1000 };
}

export const sameLock = (unlock, fingerprint) => Boolean(unlock?.fingerprint) && unlock.fingerprint === String(fingerprint || "").slice(0, 32);

// The pass the browser sends to the database for this visit. The same visit gets the same pass; only its hash is stored.
export function passFor({ eventId, subject, fingerprint, expiresAt }, key = pageSecret()) {
  const pass = createHmac("sha256", key).update(`pass|${eventId.toLowerCase()}|${subject}|${fingerprint}|${Math.floor(expiresAt / 1000)}`).digest("base64url");
  return { pass, hash: createHash("sha256").update(pass).digest("hex") };
}

export const hashToken = (token) => createHash("sha256").update(String(token), "utf8").digest("hex");
