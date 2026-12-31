import test from "node:test";
import assert from "node:assert/strict";

import { publishableKey } from "./server.js";

const set = (env) => {
  for (const name of ["GEIGER_STRIPE_SECRET_KEY", "STRIPE_SECRET_KEY", "GEIGER_STRIPE_DEMO_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "NEXT_PUBLIC_STRIPE_DEMO_PUBLISHABLE_KEY"]) {
    if (env[name]) process.env[name] = env[name];
    else delete process.env[name];
  }
};
const sale = { kind: "connected", stripeAccount: "acct_1" };
const demo = { kind: "demo" };

test("a key from the other mode is never handed to the page", () => {
  set({ STRIPE_SECRET_KEY: "sk_live_1", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_1" });
  assert.equal(publishableKey(sale), "");
  set({ STRIPE_SECRET_KEY: "sk_live_1", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_1" });
  assert.equal(publishableKey(sale), "pk_live_1");
  set({ STRIPE_SECRET_KEY: "sk_test_1", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "" });
  assert.equal(publishableKey(sale), "");
});

test("demo sales need the sandbox's own key unless they share the main account", () => {
  set({ STRIPE_SECRET_KEY: "sk_live_1", GEIGER_STRIPE_DEMO_SECRET_KEY: "sk_test_2", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_1" });
  assert.equal(publishableKey(demo), "");
  set({ STRIPE_SECRET_KEY: "sk_test_1", GEIGER_STRIPE_DEMO_SECRET_KEY: "sk_test_2", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_1" });
  assert.equal(publishableKey(demo), "");
  set({ STRIPE_SECRET_KEY: "sk_live_1", GEIGER_STRIPE_DEMO_SECRET_KEY: "sk_test_2", NEXT_PUBLIC_STRIPE_DEMO_PUBLISHABLE_KEY: "pk_test_2" });
  assert.equal(publishableKey(demo), "pk_test_2");
  set({ STRIPE_SECRET_KEY: "sk_test_1", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_1" });
  assert.equal(publishableKey(demo), "pk_test_1");
});
