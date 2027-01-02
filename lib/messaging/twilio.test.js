import test from "node:test";
import assert from "node:assert/strict";

import { inboundIntent, isFromTwilio, sendTwilio, statusEvent, twilioSignature } from "./twilio.js";

const connection = { credentials: { sid: `AC${"a".repeat(32)}`, token: "t" }, info: { smsFrom: "+15550001111", whatsappFrom: "+15550002222" } };
const answer = (status, json) => async () => new Response(JSON.stringify(json), { status });

test("a signature is only good for its own address and fields", () => {
  // The worked example from Twilio's documentation.
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const fields = { CallSid: "CA1234567890ABCDE", Caller: "+14158675309", Digits: "1234", From: "+14158675309", To: "+18005551212" };
  assert.equal(twilioSignature("12345", url, fields), "RSOYDt4T1cUTdK1PDd93/VVr8B8=");
  assert.ok(isFromTwilio("12345", url, fields, "RSOYDt4T1cUTdK1PDd93/VVr8B8="));
  assert.ok(!isFromTwilio("12345", url, { ...fields, Digits: "9" }, "RSOYDt4T1cUTdK1PDd93/VVr8B8="));
  assert.ok(!isFromTwilio("12345", url, fields, ""));
});

test("Twilio's answers become what the queue should do", async () => {
  const send = (fetcher) => sendTwilio({ connection, channel: "sms", to: "+447700900123", body: "Hi", fetcher });
  assert.deepEqual(await send(answer(201, { sid: "SM1" })), { ok: true, providerId: "SM1" });
  assert.equal((await send(answer(400, { code: 21610, message: "stop" }))).skip, "stopped");
  assert.equal((await send(answer(400, { code: 21211, message: "bad" }))).permanent, true);
  assert.equal((await send(answer(429, { code: 20429, message: "slow down" }))).permanent, false);
  assert.equal((await send(async () => { throw new Error("timeout"); })).uncertain, true);
});

test("WhatsApp uses its own sender and an approved template", async () => {
  let form;
  await sendTwilio({ connection, channel: "whatsapp", to: "+447700900123", template: { sid: "HX1", variables: { 1: "Ada" } }, fetcher: async (_, init) => { form = new URLSearchParams(init.body); return new Response("{}", { status: 201 }); } });
  assert.equal(form.get("To"), "whatsapp:+447700900123");
  assert.equal(form.get("From"), "whatsapp:+15550002222");
  assert.equal(form.get("ContentVariables"), '{"1":"Ada"}');
  assert.equal(form.get("Body"), null);
});

test("replies and delivery states are read plainly", () => {
  assert.equal(inboundIntent(" STOP. "), "stop");
  assert.equal(inboundIntent("please stop by"), "");
  assert.equal(inboundIntent("Start"), "start");
  assert.deepEqual(statusEvent({ MessageStatus: "undelivered", ErrorCode: "30003" }), { type: "failed", reason: "Twilio error 30003" });
  assert.equal(statusEvent({ MessageStatus: "queued" }), null);
});
