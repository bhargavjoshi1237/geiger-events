import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";

import { noteVisitor } from "@/lib/advertising/attribution";
import { checkStaffCode } from "@/lib/checkin/staff_code_check";
import { isNotificationEnabled } from "@/lib/email/notifications";
import { hashToken } from "@/lib/events/page_access/cookie";
import { REFUSALS } from "@/lib/events/page_access/refusals";
import { bookingRefusal, eventGate } from "@/lib/events/page_access/server";
import { splitRegistrationAnswers } from "@/lib/events/registration_answers";
import { answersByQuestion, readAnswer, rsvpError, takesRsvp } from "@/lib/events/rsvp/rules";
import { knownGuest, loadEventRow, loadRegistration, rsvpNotice, sendRsvpEmail } from "@/lib/events/rsvp/server";
import { readRsvpToken, rsvpToken } from "@/lib/events/rsvp/token";
import { ownBaseUrl } from "@/lib/net/return_url";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { UUID_RE, json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";
import { normalizeEvent } from "@/lib/supabase/events";

const TEN_MINUTES = 600;
const refuse = ({ status, code, error }) => json({ ok: false, code, error }, status);
const sameCode = (a, b) => timingSafeEqual(Buffer.from(hashToken(String(a).trim().toLowerCase())), Buffer.from(hashToken(String(b).trim().toLowerCase())));

// The code a form asks for lives only here and in the dashboard; the page is told that there is one.
async function formCodeProblem(sb, event, given) {
  if (!event.registrationForm?.needsCode) return null;
  const { data, error } = await sb.from("registration_forms").select("settings").eq("id", event.registrationForm.id).maybeSingle();
  if (error) throw new Error(`form: ${error.message}`);
  return data && sameCode(given || "", data.settings?.code || "") ? null : { status: 403, code: "form_code", error: given ? "That code isn't right." : "Enter the registration code." };
}

// What the page may know about a signed-in guest: their own earlier answer, and details to fill in for them. Nothing for anyone else.
export async function GET(request, { params }) {
  const { eventId } = await params;
  try {
    const gate = await eventGate(request, eventId);
    if (!gate.found || !gate.open) return json({ signedIn: false });
    const { emails, name, signedIn } = gate.visitor;
    if (!signedIn) return json({ signedIn: false });
    return json({ signedIn: true, ...(await knownGuest(eventId, gate.projectId, emails, name)) });
  } catch (error) {
    console.error("[e.register.known]", error);
    return json({ signedIn: false });
  }
}

// True only for a live kiosk code at an event whose kiosk may register guests; any other code makes the caller an ordinary visitor. A check that fails throws, which refuses the request.
async function fromKiosk(sb, request, eventId, { source, staffCode }) {
  if (source !== "Kiosk" || typeof staffCode !== "string" || !staffCode) return false;
  const [{ role }, rules] = await Promise.all([
    checkStaffCode(sb, request, { eventId, code: staffCode, type: "kiosk" }),
    sb.rpc("door_rules", { p_event: eventId }),
  ]);
  if (rules.error) throw new Error(`kiosk check: ${rules.error.message}`);
  return Boolean(role) && rules.data?.kiosk?.on === true && rules.data.kiosk.register === true;
}

// Files a guest's answer, or changes it when `token` is the link from their email.
// Body: { response, attending, name, email, phone, plusOnes, answers, listed, partySize, formCode, token, source, staffCode }.
// Checkout's approval request sets `labelled` and sends { answers, dietary, accessibility } the way registrations store them.
export async function POST(request, { params }) {
  const { eventId } = await params;
  if (!UUID_RE.test(String(eventId || ""))) return refuse(REFUSALS.missing);
  const sb = adminClient();
  if (!sb) return json({ ok: false, error: "Registration isn't available right now." }, 503);
  const body = await request.json().catch(() => ({}));

  try {
    const who = callerKey(request);
    // A kiosk signs in many people from one address, so its staff code is checked before the limit counts.
    const kiosk = await fromKiosk(sb, request, eventId, body);
    if (!kiosk && !(await underLimit(sb, `event-register:${eventId}:${who}`, 20, TEN_MINUTES))) return json({ ok: false, error: "Too many tries. Wait ten minutes and try again." }, 429);

    const registrationId = body.token ? readRsvpToken(body.token) : null;
    if (body.token && !registrationId) return json({ ok: false, code: "missing", error: "This link isn't complete. Open it from your email again." }, 404);
    const existing = registrationId ? await loadRegistration(registrationId) : null;
    if (registrationId && existing?.event_id !== eventId) return json({ ok: false, code: "missing", error: "We couldn't find that registration." }, 404);

    const { data: row, error: readError } = await sb.rpc("unlocked_event", { p_event_id: eventId });
    if (readError) throw new Error(`unlocked_event: ${readError.message}`);
    const event = row ? normalizeEvent(row) : null;
    if (!event) return refuse(REFUSALS.missing);

    const rsvp = takesRsvp(event);
    const labelled = body.labelled === true && !existing;
    const read = readAnswer(event, labelled ? { ...body, answers: answersByQuestion(event, body) } : body, { keepEmail: Boolean(existing) || kiosk, atDoor: kiosk });
    const answer = read.value;
    const email = existing?.email || answer?.email || String(body.email || "").trim().slice(0, 254);

    const refusal = await bookingRefusal(request, eventId, { email, kind: rsvp ? "rsvp" : "register", ownLink: Boolean(existing) || kiosk });
    // Giving a place back is welcome after the deadline too.
    const givingBack = existing && answer?.response === "no" && refusal && refusal.code !== "missing" && refusal.code !== "ended";
    if (refusal && !givingBack) return refuse(refusal);
    // What's wrong with an answer names the form's questions, so only somebody who may see the page hears it.
    if (read.problem) return json({ ok: false, code: "invalid", error: read.problem }, 400);
    if (!existing && !kiosk) {
      if (event.registrationForm?.needsCode && !(await underLimit(sb, `event-form-code:${eventId}:${who}`, 10, TEN_MINUTES))) return json({ ok: false, error: "Too many tries. Wait ten minutes and try again." }, 429);
      const wrong = await formCodeProblem(sb, event, body.formCode);
      if (wrong) return refuse(wrong);
    }

    const split = splitRegistrationAnswers(event.questions, answer.answers);
    if (labelled) Object.assign(split, { dietary: String(body.dietary || "").slice(0, 2000), accessibility: String(body.accessibility || "").slice(0, 2000) });
    // Ties the answer to the tracked link this visit came from. It never throws.
    await noteVisitor(request, { eventId, email });
    const { data: saved, error } = await sb.rpc("save_rsvp", {
      p_event: eventId, p_response: answer.response, p_name: answer.name, p_email: email, p_registration: existing?.id || null, p_phone: answer.phone || null,
      p_plus_ones: answer.plusOnes, p_party: answer.partySize, p_answers: split.answers, p_dietary: split.dietary || null, p_accessibility: split.accessibility || null,
      p_listed: answer.listed, p_source: kiosk ? "Kiosk" : "Online", p_attending: answer.attending,
    });
    if (error) {
      const known = rsvpError(error.message, error.details);
      if (known) return refuse(known);
      throw new Error(`save_rsvp: ${error.message}`);
    }

    const baseUrl = ownBaseUrl(request);
    if (saved.duplicate) {
      // Whoever typed the address isn't told more than that it's taken; its owner gets the link.
      const [eventRow, registration] = await Promise.all([loadEventRow(eventId), loadRegistration(saved.id)]);
      const mayEmail = await underLimit(sb, `rsvp-link:${saved.id}`, 3, 3600);
      const sent = mayEmail && eventRow && registration ? await sendRsvpEmail("link", { event: eventRow, registration, baseUrl }) : { ok: false };
      return json({ ok: false, code: "duplicate", error: sent.ok ? "This address has already registered. We've emailed it a link to see or change the answer." : "This address has already registered. Use the link in its confirmation email to change the answer." }, 409);
    }

    const emails = rsvp && saved.status !== saved.previous && Boolean(email) && !(saved.status === "Confirmed" && event.rsvp?.sendConfirmation === false) && (await isNotificationEnabled(event.projectId, rsvpNotice(saved.status)));
    if (emails) {
      after(async () => {
        try {
          const [eventRow, registration] = await Promise.all([loadEventRow(eventId), loadRegistration(saved.id)]);
          if (eventRow && registration) await sendRsvpEmail(saved.status, { event: eventRow, registration, baseUrl });
        } catch (e) {
          console.error("[e.register.email]", e);
        }
      });
    }
    return json({ ok: true, status: saved.status, position: saved.position, registration: { id: saved.id, status: saved.status, partySize: saved.partySize }, token: rsvpToken(saved.id), emails });
  } catch (error) {
    console.error("[e.register]", error);
    return json({ ok: false, error: "Couldn't save your answer. Please try again." }, 500);
  }
}
