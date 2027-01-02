import { allowHit, callerKey } from "@/lib/messaging/public";
import { UUID } from "@/lib/messaging/guard";
import { adminClient } from "@/lib/supabase/admin";

import { rows } from "./db.js";
import { LINK_REFUSALS, linkState, linkToken, readLinkToken } from "./link_token.js";

const DAY = 86_400_000;
const COLUMNS = "id,project_id,event_id,kind,subject_id,version,email,expires_at,revoked_at,sent_at,opened_at,created_by";

export const linkPath = (link) => `/e/${link.kind}/${linkToken(link.kind, link.id, link.version)}`;

export async function findLink(sb, kind, subjectId) {
  const { data, error } = await sb.from("conference_links").select(COLUMNS).eq("kind", kind).eq("subject_id", subjectId).maybeSingle();
  if (error) throw new Error(`conference_links: ${error.message}`);
  return data || null;
}

// A link lasts until three months after the event, and half a year when no event is known.
export function linkExpiry(event, now = new Date()) {
  const day = event?.event_date ? Date.parse(`${String(event.event_date).slice(0, 10)}T00:00:00Z`) : NaN;
  return new Date(Math.max(now.getTime() + 30 * DAY, Number.isFinite(day) ? day + 90 * DAY : now.getTime() + 180 * DAY)).toISOString();
}

// The person's link, made the first time. `renew` replaces it, so every link sent before stops working. A revoked or expired one is always renewed.
export async function ensureLink(sb, { projectId, kind, subjectId, event = null, email = "", userId = null, renew = false, lasting = false }) {
  const expires_at = lasting ? null : linkExpiry(event);
  const address = String(email || "").trim().toLowerCase();
  await rows(sb.from("conference_links").upsert({ project_id: projectId, kind, subject_id: subjectId, event_id: event?.id || null, email: address, expires_at, created_by: userId }, { onConflict: "kind,subject_id", ignoreDuplicates: true }), "link");
  const link = await findLink(sb, kind, subjectId);
  const stale = linkState(link, link.version) !== "ok";
  // A page opened with one address must not follow the record to another person.
  const moved = Boolean(link.email && address && link.email !== address);
  const patch = renew || stale || moved ? { version: link.version + 1, revoked_at: null, expires_at, email: address, opened_at: null, sent_at: null } : { expires_at, ...(address ? { email: address } : {}) };
  const { data, error } = await sb.from("conference_links").update({ ...patch, ...(event?.id ? { event_id: event.id } : {}) }).eq("id", link.id).eq("version", link.version).select(COLUMNS).maybeSingle();
  if (error) throw new Error(`link: ${error.message}`);
  return data || findLink(sb, kind, subjectId);
}

export const markSent = (sb, link) => rows(sb.from("conference_links").update({ sent_at: new Date().toISOString() }).eq("id", link.id), "link sent");
export const revokeLink = (sb, kind, subjectId) => rows(sb.from("conference_links").update({ revoked_at: new Date().toISOString() }).eq("kind", kind).eq("subject_id", subjectId).is("revoked_at", null).select("id"), "revoke");

// Opens a personal page: { sb, link } when the link is good, or { refused } with the sentence to show.
export async function openLink(kind, token) {
  const sb = adminClient();
  if (!sb) return { refused: "This page isn't available right now. Try again later." };
  const parts = readLinkToken(kind, decodeURIComponent(String(token || "")));
  if (!parts) return { refused: "This link is incomplete. Open it from your email again." };
  const { data: link, error } = await sb.from("conference_links").select(COLUMNS).eq("id", parts.id).eq("kind", kind).maybeSingle();
  if (error) throw new Error(`conference_links: ${error.message}`);
  const state = linkState(link, parts.version);
  if (state !== "ok") return { refused: LINK_REFUSALS[state] };
  if (!link.opened_at) await rows(sb.from("conference_links").update({ opened_at: new Date().toISOString() }).eq("id", link.id), "link opened");
  return { sb, link };
}

const no = (error, status) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

// Runs one save from a personal page. `work({ sb, link, body, request })` returns the answer, or { error, status }.
export async function withLink(kind, request, params, work, { limit = 60, seconds = 600 } = {}) {
  try {
    const opened = await openLink(kind, (await params).token);
    if (opened.refused) return no(opened.refused, 403);
    if (!(await allowHit(opened.sb, `link:${opened.link.id}`, limit, seconds)) || !(await allowHit(opened.sb, `link-from:${callerKey(request)}`, 600, 600))) return no("That's a lot at once. Wait a few minutes and try again.", 429);
    const form = String(request.headers.get("content-type") || "").startsWith("multipart/");
    const body = form ? await request.formData() : await request.json().catch(() => ({}));
    const result = await work({ ...opened, body, request });
    return result?.error ? no(result.error, result.status || 400) : Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(`[conference.${kind}]`, error);
    return no("That didn't save. Please try again.", 500);
  }
}

export const isId = (value) => UUID.test(String(value || ""));
