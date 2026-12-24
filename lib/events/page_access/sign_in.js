import { createHmac, randomInt } from "node:crypto";
import { cookies } from "next/headers";

import { sendNotificationEmail } from "@/lib/email/notifications";
import { SESSION_COOKIE, randomToken, sessionCookieOptions } from "@/lib/portal/session";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

import { pageSecret } from "./cookie.js";

const CODE_MINUTES = 10;
const SESSION_DAYS = 30;

const codeHash = (eventId, email, code) => createHmac("sha256", pageSecret()).update(`code|${eventId}|${email}|${code}`).digest("hex");

// Emails a six-digit code. The message never names the event, because anyone can type anyone's address.
export async function sendSignInCode(eventId, email) {
  const sb = adminClient();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { error } = await sb.from("attendee_codes").insert({ event_id: eventId, email, code_hash: codeHash(eventId, email, code), expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString() });
  if (error) throw new Error(`attendee_codes: ${error.message}`);
  return sendNotificationEmail({
    projectId: null,
    notification: null,
    template: "events.attendee_code",
    to: email,
    subject: `${code} is your sign-in code`,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: "Your sign-in code",
      body: `<p style="margin:0 0 14px;font-size:28px;font-weight:700;letter-spacing:6px;color:#111827">${escapeHtml(code)}</p>` + paragraph(`Type it on the event page to continue. It works for ${CODE_MINUTES} minutes.`),
      footer: "If you didn't ask for this code, you can ignore this email. Never share it with anyone.",
    }),
  });
}

// Signs the attendee in when the code is right: the same account and session as the ticket portal. False when it isn't.
export async function signInWithCode(eventId, email, code) {
  const sb = adminClient();
  const { data: right, error } = await sb.rpc("take_attendee_code", { p_event: eventId, p_email: email, p_hash: codeHash(eventId, email, String(code).replace(/\D/g, "")) });
  if (error) throw new Error(`take_attendee_code: ${error.message}`);
  if (!right) return false;

  const find = () => sb.from("portal_members").select("id").eq("email", email).maybeSingle();
  let { data: member, error: readError } = await find();
  if (!member && !readError) {
    await sb.from("portal_members").insert({ email });
    ({ data: member, error: readError } = await find());
  }
  if (readError || !member) throw new Error(`portal_members: ${readError?.message || "not created"}`);

  const { token, tokenHash } = randomToken();
  const { error: sessionError } = await sb.from("portal_sessions").insert({ member_id: member.id, token_hash: tokenHash, expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString() });
  if (sessionError) throw new Error(`portal_sessions: ${sessionError.message}`);
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_DAYS * 86_400));
  return true;
}
