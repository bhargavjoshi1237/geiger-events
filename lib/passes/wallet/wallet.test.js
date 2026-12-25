import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";

import { applePass, googleSaveUrl, manifestOf, walletTicket } from "./content.js";
import { certificateId, signDetached } from "./cms.js";
import { children, integer, oid, seq, set, tlv } from "./der.js";

const order = {
  id: "0f8b1c2d-0000-4000-8000-000000000001", eventId: "e1", orderCode: "GE-0F8B1C2D", buyerName: "Ada", eventName: "Gala", organizer: "",
  ticket: "VIP", quantity: 2, seatLabel: "A1, A2", venue: "Hall", address: "1 Road", city: "Leeds", eventDate: "2026-06-01", eventTime: "19:30", timezone: "Europe/London",
};
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

test("the pass carries the code the door scans and the event's own start time", () => {
  const pass = applePass(walletTicket(order), { passTypeId: "pass.test", teamId: "TEAM" });
  assert.equal(pass.barcodes[0].message, order.id);
  assert.equal(pass.relevantDate, "2026-06-01T18:30:00.000Z");
  assert.deepEqual(pass.eventTicket.auxiliaryFields.map((f) => f.value), ["VIP × 2", "A1, A2", "Ada"]);
  assert.equal(applePass(walletTicket({ ...order, eventTime: "" }), {}).relevantDate, undefined);
  assert.deepEqual(manifestOf([{ name: "a", data: Buffer.from("x") }]), { a: createHash("sha1").update("x").digest("hex") });
});

test("the Google link is a token signed by the service account", () => {
  const url = googleSaveUrl(walletTicket(order), { issuerId: "33", email: "a@b.c", key: privateKey });
  const [head, body, signature] = url.split("/save/")[1].split(".");
  assert.equal(createVerify("sha256").update(`${head}.${body}`).verify(publicKey, signature, "base64url"), true);
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  assert.equal(claims.aud, "google");
  assert.equal(claims.payload.eventTicketObjects[0].classId, claims.payload.eventTicketClasses[0].id);
});

test("the signature covers the manifest's hash and names the certificate it was made with", () => {
  const name = seq(set(seq(oid("2.5.4.3"), tlv(0x0c, Buffer.from("Test")))));
  const certificate = seq(seq(tlv(0xa0, integer(2)), integer(7), seq(oid("1.2.840.113549.1.1.11")), name));
  assert.deepEqual(certificateId(certificate), seq(name, integer(7)));

  const content = Buffer.from("{}");
  const signedData = children(children(signDetached(content, { key: privateKey, certificates: [certificate] }))[1].raw)[0].raw;
  const signer = children(children(children(signedData)[4].raw)[0].raw);
  const attributes = Buffer.concat([Buffer.from([0x31]), signer[3].raw.subarray(1)]);
  assert.ok(attributes.includes(createHash("sha256").update(content).digest()));
  const signature = signer[5].raw.subarray(signer[5].raw.length - 256);
  assert.equal(createVerify("sha256").update(attributes).verify(publicKey, signature), true);
});
