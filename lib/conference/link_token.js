import { createHmac, timingSafeEqual } from "node:crypto";

import { pageSecret } from "../events/page_access/cookie.js";

// The link to someone's own page: <link id>.<version>.<signature>. It names a row in conference_links, which decides whether it still works.
export const LINK_KINDS = ["speaker", "partner", "paper", "affiliate", "reviewer"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sign = (kind, id, version, key) => createHmac("sha256", key).update(`conference|${kind}|${id.toLowerCase()}|${version}`).digest("base64url").slice(0, 32);

export function linkToken(kind, id, version, key = pageSecret()) {
  if (!LINK_KINDS.includes(kind) || !UUID.test(id) || !key) throw new Error("A personal link needs a kind, an id and a key.");
  return `${id.toLowerCase()}.${version}.${sign(kind, id, version, key)}`;
}

// { id, version } behind a genuine link, or null. A link for one kind of page never opens another.
export function readLinkToken(kind, token, key = pageSecret()) {
  const [id, version, signature, ...rest] = String(token ?? "").split(".");
  if (rest.length || !key || !LINK_KINDS.includes(kind) || !UUID.test(id || "") || !/^[1-9]\d{0,8}$/.test(version || "") || !signature) return null;
  const expected = Buffer.from(sign(kind, id, version, key));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? { id: id.toLowerCase(), version: Number(version) } : null;
}

// Whether the row behind a genuine link still lets it in: "ok", "replaced", "revoked" or "expired".
export function linkState(row, version, now = new Date()) {
  if (!row || row.version !== version) return "replaced";
  if (row.revoked_at) return "revoked";
  return row.expires_at && new Date(row.expires_at) <= now ? "expired" : "ok";
}

export const LINK_REFUSALS = {
  replaced: "This link has been replaced by a newer one. Use the latest email you were sent.",
  revoked: "This link was switched off by the organizer.",
  expired: "This link has expired. Ask the organizer for a new one.",
};
