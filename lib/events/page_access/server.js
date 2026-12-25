import { cookies } from "next/headers";

import { emailPattern } from "@/lib/portal/email_pattern";
import { activeMemberships } from "@/lib/portal/memberships";
import { getSessionMember } from "@/lib/portal/session";
import { userClient, UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

import { UNLOCK_TTL_MS, passFor, readUnlock, sameLock, signUnlock, unlockCookieName } from "./cookie.js";
import { REFUSALS } from "./refusals.js";
import { readSignedId, signedId } from "./signed_id.js";

const HOUR = 3_600_000;

// Who is asking, from sessions we can check: the dashboard's and the attendee portal's.
export async function visitorIdentity(request) {
  const [staff, member] = await Promise.all([
    userClient(request).catch(() => null),
    getSessionMember().catch(() => null),
  ]);
  const user = staff?.user || null;
  const emails = [user?.email_confirmed_at ? user.email : null, member?.email].filter(Boolean).map((email) => String(email).trim().toLowerCase());
  return { userId: user?.id || null, memberId: member?.id || null, name: member?.name || user?.user_metadata?.full_name || "", emails: [...new Set(emails)], signedIn: emails.length > 0 };
}

// Whether this request may see and use one event. { found, open, lock, via, projectId, requireSignin, visitor, unlock }.
export async function eventGate(request, eventId, { visitor = null, unlock: given = null } = {}) {
  const sb = adminClient();
  if (!sb || !UUID_RE.test(String(eventId || ""))) return { found: false, open: false };
  const [who, store] = await Promise.all([visitor || visitorIdentity(request), cookies()]);
  const unlock = given || readUnlock(store.get(unlockCookieName(eventId))?.value, eventId);
  const { data: gate, error } = await sb.rpc("event_page_gate", {
    p_event: eventId, p_user: who.userId, p_emails: who.emails, p_invite: unlock?.via === "invite" ? unlock.inviteId : null,
  });
  if (error) throw new Error(`event_page_gate: ${error.message}`);
  if (!gate) return { found: false, open: false, visitor: who };
  const byPassword = gate.lock === "password" && unlock?.via === "password" && sameLock(unlock, gate.fingerprint);
  const via = gate.via || (byPassword ? "password" : null);
  return { found: true, open: Boolean(via), via, lock: gate.lock, projectId: gate.projectId, draft: gate.draft, fingerprint: gate.fingerprint, requireSignin: gate.requireSignin, visitor: who, unlock };
}

// The pass that lets this visitor's browser read a locked event straight from the database. Null when the page isn't locked.
export async function passForVisit(eventId, gate) {
  if (!gate.open || !gate.lock) return null;
  const sb = adminClient();
  const byCookie = gate.via === "password" || (gate.via === "invited" && gate.unlock?.via === "invite");
  // Whoever is let in by who they are gets an hour at a time, so losing access ends soon after.
  const expiresAt = byCookie ? Math.min(gate.unlock.expiresAt, Date.now() + 12 * HOUR) : (Math.floor(Date.now() / HOUR) + 2) * HOUR;
  const inviteId = byCookie && gate.unlock?.inviteId ? gate.unlock.inviteId : null;
  const subject = byCookie ? `${gate.via}:${inviteId || ""}` : `${gate.via}:${gate.visitor.userId || ""}:${gate.visitor.memberId || ""}`;
  const { pass, hash } = passFor({ eventId, subject, fingerprint: gate.fingerprint, expiresAt: byCookie ? gate.unlock.expiresAt : expiresAt });
  const { error } = await sb.rpc("grant_event_pass", {
    p_event: eventId, p_hash: hash, p_fingerprint: gate.fingerprint, p_expires: new Date(expiresAt).toISOString(), p_invite: inviteId,
  });
  if (error) throw new Error(`grant_event_pass: ${error.message}`);
  return pass;
}

export async function setUnlockCookie(eventId, { via, inviteId = null, fingerprint }) {
  const maxAge = UNLOCK_TTL_MS[via];
  const value = signUnlock({ eventId, via, inviteId, fingerprint, expiresAt: Date.now() + maxAge });
  const store = await cookies();
  store.set(unlockCookieName(eventId), value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: process.env.NEXT_PUBLIC_BASE_PATH || "/", maxAge: Math.floor(maxAge / 1000),
  });
  return readUnlock(value, eventId);
}

export const inviteUrl = (baseUrl, eventId, inviteId) => `${baseUrl}/e/${eventId}?invite=${signedId("invite", inviteId)}`;

// The live invitation behind an emailed link, or null.
export async function inviteByToken(eventId, token) {
  const id = readSignedId("invite", token);
  if (!id) return null;
  const sb = adminClient();
  const { data, error } = await sb.from("event_invites").select("id,email,name,opened_at").eq("event_id", eventId).eq("id", id).is("revoked_at", null).maybeSingle();
  if (error) throw new Error(`event_invites: ${error.message}`);
  if (data && !data.opened_at) await sb.from("event_invites").update({ opened_at: new Date().toISOString() }).eq("id", data.id);
  return data || null;
}

async function isMember(gate) {
  if (gate.via === "staff") return true;
  for (const email of gate.visitor.emails) if ((await activeMemberships(email, gate.projectId)).length) return true;
  return false;
}

// Whether the organizer blocked one of these addresses. Asked in parts, so a big group order still fits in a request.
async function anyBlocked(projectId, emails) {
  const list = [...new Set(emails.filter((e) => typeof e === "string").map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (let i = 0; i < list.length; i += 40) {
    const match = list.slice(i, i + 40).map((e) => `email.ilike.${JSON.stringify(emailPattern(e))}`).join(",");
    const { data, error } = await adminClient().from("contacts").select("id").eq("project_id", projectId).eq("blocked", true).is("deleted_at", null).or(match).limit(1);
    if (error) throw new Error(`blocked contacts: ${error.message}`);
    if (data.length) return true;
  }
  return false;
}

// Why this person can't register or buy, as { status, code, error }, or null when they can.
// Every public route that books anything on an event calls it: kind is "rsvp", "register" or "checkout".
// `guests` are the addresses of the other people on the order.
// `ownLink` is set for a guest using the personal link from their email, which stands in for the page lock and the sign-in.
export async function bookingRefusal(request, eventId, { email = "", guests = [], kind = "register", ownLink = false } = {}) {
  const gate = await eventGate(request, eventId);
  if (!gate.found || (gate.draft && gate.via !== "staff")) return REFUSALS.missing;
  if (!ownLink) {
    if (!gate.open) return gate.lock === "password" ? REFUSALS.password : REFUSALS.private;
    if (gate.requireSignin && !gate.visitor.signedIn) return REFUSALS.signin;
  }
  const { data: code, error } = await adminClient().rpc("booking_refusal", { p_event: eventId, p_email: String(email || "").trim(), p_kind: kind });
  if (error) throw new Error(`booking_refusal: ${error.message}`);
  if (code && !(code === "members_only" && (ownLink || (await isMember(gate))))) return REFUSALS[code] || REFUSALS.closed;
  return guests.length && (await anyBlocked(gate.projectId, guests)) ? REFUSALS.blocked_guest : null;
}
