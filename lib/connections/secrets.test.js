import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { isSecretsConfigured, openSecret, sealSecret } from "./secrets.js";

const env = { GEIGER_SECRETS_KEY: randomBytes(32).toString("base64") };
const scope = { projectId: "p1", kind: "twilio" };

test("a credential opens only for its own project and connection", () => {
  const sealed = sealSecret({ token: "abc" }, scope, env);
  assert.ok(!sealed.includes("abc"));
  assert.deepEqual(openSecret(sealed, scope, env), { token: "abc" });
  assert.throws(() => openSecret(sealed, { ...scope, projectId: "p2" }, env));
  assert.throws(() => openSecret(sealed, { ...scope, kind: "meta_ads" }, env));
  assert.throws(() => openSecret(`${sealed.slice(0, -2)}xx`, scope, env));
});

test("an old key still opens what it sealed, and no key means no sealing", () => {
  const sealed = sealSecret({ a: 1 }, scope, env);
  const next = { GEIGER_SECRETS_KEY: randomBytes(32).toString("hex"), GEIGER_SECRETS_KEY_PREVIOUS: env.GEIGER_SECRETS_KEY };
  assert.deepEqual(openSecret(sealed, scope, next), { a: 1 });
  assert.equal(isSecretsConfigured({ GEIGER_SECRETS_KEY: "short" }), false);
  assert.throws(() => sealSecret({ a: 1 }, scope, {}));
});
