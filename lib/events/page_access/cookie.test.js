import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { UNLOCK_TTL_MS, pageSecret, passFor, readUnlock, sameLock, signUnlock, unlockCookieName } from "./cookie.js";

const key = pageSecret({ EVENT_ACCESS_SECRET: "one" });
const eventId = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const invite = "33333333-3333-4333-8333-333333333333";
const now = Date.parse("2026-12-24T10:00:00Z");
const fingerprint = "f".repeat(64);
const cookie = (over = {}) => signUnlock({ eventId, via: "password", fingerprint, expiresAt: now + UNLOCK_TTL_MS.password, ...over }, key);
const read = (value, id = eventId, at = now) => readUnlock(value, id, { now: at, key });

test("a genuine cookie opens its own event until it expires", () => {
  const unlock = read(cookie());
  assert.equal(unlock.via, "password");
  assert.equal(sameLock(unlock, fingerprint), true);
  assert.equal(read(cookie(), eventId, now + UNLOCK_TTL_MS.password - 1000).via, "password");
  assert.equal(read(cookie(), eventId, now + UNLOCK_TTL_MS.password + 1000), null);
});

test("a cookie never opens another event", () => {
  assert.equal(read(cookie(), other), null);
  assert.notEqual(unlockCookieName(eventId), unlockCookieName(other));
});

test("a changed, forged or foreign cookie is refused", () => {
  const [prefix, body, signature] = cookie().split(".");
  const later = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), x: 4_000_000_000 })).toString("base64url");
  assert.equal(read(`${prefix}.${later}.${signature}`), null);
  assert.equal(read(`${prefix}.${body}.${signature.slice(0, -2)}AA`), null);
  assert.equal(read(signUnlock({ eventId, via: "password", fingerprint, expiresAt: now + 1e6 }, pageSecret({ EVENT_ACCESS_SECRET: "two" }))), null);
  for (const junk of ["", null, undefined, "ev1", "ev1..", "a.b.c", `${cookie()}.x`]) assert.equal(read(junk), null);
});

test("a new password ends cookies given out for the old one", () => {
  assert.equal(sameLock(read(cookie()), "0".repeat(64)), false);
  assert.equal(sameLock(null, fingerprint), false);
});

test("an invitation cookie names its invitation", () => {
  assert.equal(read(cookie({ via: "invite", inviteId: invite })).inviteId, invite);
  assert.equal(read(cookie({ via: "invite", inviteId: null })), null);
  assert.equal(read(cookie({ via: "staff" })), null);
});

test("the password is in neither the cookie nor the pass", () => {
  const print = createHash("sha256").update("event:password:hunter2").digest("hex");
  const { pass, hash } = passFor({ eventId, subject: "password", fingerprint: print, expiresAt: now }, key);
  assert.equal(`${Buffer.from(cookie({ fingerprint: print }).split(".")[1], "base64url")}${pass}${hash}`.includes("hunter2"), false);
  assert.equal(passFor({ eventId, subject: "password", fingerprint: print, expiresAt: now }, key).pass, pass);
  assert.notEqual(passFor({ eventId: other, subject: "password", fingerprint: print, expiresAt: now }, key).pass, pass);
});

test("no secret, no cookie", () => {
  assert.throws(() => pageSecret({}), /No secret/);
});
