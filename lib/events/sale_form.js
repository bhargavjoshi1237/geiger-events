import { createHash, timingSafeEqual } from "node:crypto";

import { readAnswer } from "@/lib/events/rsvp/rules";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { adminClient } from "@/lib/supabase/admin";

const digest = (value) => createHash("sha256").update(String(value ?? "").trim().toLowerCase()).digest();

// Why the code of the form attached to an event doesn't let this order through, as { error, status }, or null.
export async function formCodeProblem(request, event, formCode) {
  const code = event.registrationForm?.code;
  if (!code) return null;
  if (!String(formCode ?? "").trim()) return { error: "Enter the registration code.", status: 403 };
  // Counted before it's compared, or the limit would still tell a right guess from a wrong one.
  if (!(await underLimit(adminClient(), `checkout-form-code:${event.id}:${callerKey(request)}`, 20, 600))) {
    return { error: "Too many tries. Wait ten minutes and try again.", status: 429 };
  }
  return timingSafeEqual(digest(formCode), digest(code)) ? null : { error: "That registration code isn't right.", status: 403 };
}

// Checks an order against the form attached to its event: { error, status }, or { answers } holding only what may be saved.
export async function checkSaleForm(request, event, { answers, formCode }) {
  const wrongCode = await formCodeProblem(request, event, formCode);
  if (wrongCode) return wrongCode;
  const read = readAnswer(event, { answers }, { keepEmail: true });
  return read.problem ? { error: read.problem, status: 400 } : { answers: read.value.answers };
}
