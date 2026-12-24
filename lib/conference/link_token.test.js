import assert from "node:assert/strict";
import test from "node:test";

import { linkState, linkToken, readLinkToken } from "./link_token.js";

const ID = "11111111-2222-4333-8444-555555555555";
const KEY = "a-secret-for-tests";

test("a genuine link opens its own page and nothing else", () => {
  const token = linkToken("speaker", ID, 3, KEY);
  assert.deepEqual(readLinkToken("speaker", token, KEY), { id: ID, version: 3 });
  for (const kind of ["partner", "paper", "affiliate", "reviewer", "admin"]) assert.equal(readLinkToken(kind, token, KEY), null);
  assert.equal(readLinkToken("speaker", token, "another-key"), null);
});

test("changing the id, the version or the signature breaks it", () => {
  const token = linkToken("partner", ID, 1, KEY);
  const [id, version, sig] = token.split(".");
  for (const bad of [`${id.replace("1", "2")}.${version}.${sig}`, `${id}.2.${sig}`, `${id}.${version}.${sig.slice(0, -1)}`, `${token}.x`, `${id}.${version}`, "", null, "..", `${id}.0.${sig}`]) assert.equal(readLinkToken("partner", bad, KEY), null);
});

test("no key, no link", () => {
  assert.throws(() => linkToken("speaker", ID, 1, ""));
  assert.equal(readLinkToken("speaker", linkToken("speaker", ID, 1, KEY), ""), null);
});

test("replacing, revoking and expiry each stop a link", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const row = { version: 2, revoked_at: null, expires_at: "2027-01-11T00:00:00Z" };
  assert.equal(linkState(row, 2, now), "ok");
  assert.equal(linkState(row, 1, now), "replaced");
  assert.equal(linkState(null, 1, now), "replaced");
  assert.equal(linkState({ ...row, revoked_at: "2027-01-09T00:00:00Z" }, 2, now), "revoked");
  assert.equal(linkState(row, 2, new Date("2027-01-11T00:00:00Z")), "expired");
  assert.equal(linkState({ ...row, expires_at: null }, 2, now), "ok");
});
