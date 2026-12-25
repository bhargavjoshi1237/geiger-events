import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";

import { getSessionMember } from "@/lib/portal/session";

const COOKIE = "geE_ask";

// Who is answering: a signed-in guest, or this browser. One answer each.
export async function respondent({ create = false } = {}) {
  const member = await getSessionMember();
  if (member?.email) return { member, key: `email:${member.email.trim().toLowerCase()}` };
  const store = await cookies();
  let id = store.get(COOKIE)?.value;
  if (!/^[0-9a-f-]{36}$/.test(id || "")) {
    if (!create) return { member: null, key: "" };
    id = randomUUID();
    store.set(COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 365 * 86400 });
  }
  return { member: null, key: `browser:${id}` };
}
