import { createHmac, timingSafeEqual } from "node:crypto";

import { SERVICE_SID } from "./twilio_ids.js";

// The project's own Twilio account: texts and WhatsApp. Twilio bills the customer directly.

const API = "https://api.twilio.com/2010-04-01";
const TIMEOUT_MS = 12_000;

// Twilio's answer to a number that can never work, and to one that asked to stop.
const BAD_NUMBER = new Set([21211, 21214, 21217, 21219, 21408, 21612, 21614, 63003, 63024]);
const OPTED_OUT = 21610;

async function call(url, { sid, token, form, fetcher = fetch }) {
  let res;
  try {
    res = await fetcher(url, {
      method: form ? "POST" : "GET",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // No answer: a text may still have gone out.
    return { ok: false, uncertain: true, error: "Twilio didn't answer." };
  }
  const json = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, json };
  return { ok: false, status: res.status, code: Number(json.code) || null, uncertain: res.status >= 500, error: json.message || `Twilio answered ${res.status}.` };
}

// The account's name when the credentials work.
export async function checkAccount({ sid, token, fetcher }) {
  const res = await call(`${API}/Accounts/${sid}.json`, { sid, token, fetcher });
  if (!res.ok) return { ok: false, error: res.status === 401 ? "Twilio didn't accept that Account SID and Auth Token." : res.error };
  if (res.json.status && res.json.status !== "active") return { ok: false, error: `This Twilio account is ${res.json.status}.` };
  return { ok: true, name: res.json.friendly_name || "", trial: res.json.type === "Trial" };
}

// The WhatsApp templates Meta has approved for this account.
export async function listTemplates({ sid, token, fetcher }) {
  const res = await call("https://content.twilio.com/v1/ContentAndApprovals?PageSize=200", { sid, token, fetcher });
  if (!res.ok) return { ok: false, error: res.error };
  const templates = (res.json.contents || []).map((t) => ({
    sid: t.sid,
    name: t.friendly_name || t.sid,
    language: t.language || "",
    variables: Object.keys(t.variables || {}),
    body: Object.values(t.types || {}).map((type) => type?.body).find(Boolean) || "",
    status: t.approval_requests?.status || t.approvals?.whatsapp?.status || "unknown",
  }));
  return { ok: true, templates };
}

// `connection` = { credentials: { sid, token }, info: { smsFrom, whatsappFrom } }.
export async function sendTwilio({ connection, channel, to, body, template, statusUrl, fetcher }) {
  const { sid, token } = connection.credentials;
  const from = channel === "whatsapp" ? connection.info.whatsappFrom : connection.info.smsFrom;
  if (!from) return { ok: false, permanent: true, error: channel === "whatsapp" ? "Add your WhatsApp sender in SMS & WhatsApp settings." : "Add your text sender in SMS & WhatsApp settings." };
  const form = { To: channel === "whatsapp" ? `whatsapp:${to}` : to };
  if (SERVICE_SID.test(from)) form.MessagingServiceSid = from;
  else form.From = channel === "whatsapp" ? `whatsapp:${from}` : from;
  if (template) {
    form.ContentSid = template.sid;
    form.ContentVariables = JSON.stringify(template.variables || {});
  } else {
    form.Body = body;
  }
  if (statusUrl?.startsWith("https://")) form.StatusCallback = statusUrl;
  const res = await call(`${API}/Accounts/${sid}/Messages.json`, { sid, token, form, fetcher });
  if (res.ok) return { ok: true, providerId: res.json.sid };
  if (res.code === OPTED_OUT) return { ok: false, skip: "stopped", optedOut: true };
  // Wrong credentials fail every message alike, so they aren't retried.
  return { ...res, permanent: BAD_NUMBER.has(res.code) || [400, 401, 403, 404].includes(res.status) };
}

// Twilio signs its calls: the exact address it called, then every field in name order, HMAC-SHA1 with the account's token.
export function twilioSignature(token, url, fields = {}) {
  const text = Object.keys(fields).sort().reduce((all, key) => all + key + fields[key], url);
  return createHmac("sha1", token).update(text, "utf8").digest("base64");
}

export function isFromTwilio(token, url, fields, signature) {
  const want = Buffer.from(twilioSignature(token, url, fields));
  const got = Buffer.from(String(signature || ""));
  return want.length === got.length && timingSafeEqual(want, got);
}

// Twilio's message states as the queue's own events.
export function statusEvent(fields) {
  const status = String(fields.MessageStatus || fields.SmsStatus || "").toLowerCase();
  if (status === "delivered" || status === "read") return { type: status === "read" ? "opened" : "delivered" };
  if (status === "undelivered" || status === "failed") return { type: "failed", reason: `Twilio error ${fields.ErrorCode || "unknown"}` };
  return null;
}

const STOP_WORDS = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "revoke", "optout"]);
const START_WORDS = new Set(["start", "unstop", "yes"]);
export function inboundIntent(body) {
  const word = String(body || "").trim().toLowerCase().replace(/[^a-z]/g, "");
  return STOP_WORDS.has(word) ? "stop" : START_WORDS.has(word) ? "start" : "";
}
