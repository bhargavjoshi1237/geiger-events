import { createHmac, timingSafeEqual } from "node:crypto";

import { pageSecret } from "./cookie.js";

// A link that names one row and can't be made up: <id>.<signature>. `purpose` keeps an invitation's link from working as an RSVP's.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sign = (purpose, id, key) => createHmac("sha256", key).update(`${purpose}|${id.toLowerCase()}`).digest("base64url").slice(0, 32);

export const signedId = (purpose, id, key = pageSecret()) => `${id}.${sign(purpose, id, key)}`;

// The id behind a genuine link, or null.
export function readSignedId(purpose, value, key = pageSecret()) {
  const [id, signature, ...rest] = String(value ?? "").split(".");
  if (rest.length || !UUID.test(id || "") || !signature) return null;
  const expected = Buffer.from(sign(purpose, id, key));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id.toLowerCase() : null;
}
