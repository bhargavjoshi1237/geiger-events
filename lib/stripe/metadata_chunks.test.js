import test from "node:test";
import assert from "node:assert/strict";

import { packMetadata, unpackMetadata } from "./metadata_chunks.js";

test("a 50-person group survives Stripe's 500-character value cap", () => {
  const attendees = Array.from({ length: 50 }, (_, i) => ({ name: `Zoë Müller 🎟️ ${i}`, email: `guest${i}@example.com` }));
  const packed = packMetadata("attendees", attendees);
  assert.ok(Object.keys(packed).length > 1);
  assert.ok(Object.values(packed).every((v) => v.length <= 500));
  assert.deepEqual(unpackMetadata(packed, "attendees"), attendees);
});

test("oversized values are refused instead of cut short", () => {
  assert.equal(packMetadata("extra", "x".repeat(10_000)), null);
});

test("empty, missing and older single-key values read back safely", () => {
  assert.equal(unpackMetadata(packMetadata("extra", null), "extra"), null);
  assert.equal(unpackMetadata({}, "extra"), null);
  assert.deepEqual(unpackMetadata({ extra: '{"formId":"f1"}' }, "extra"), { formId: "f1" });
  assert.equal(unpackMetadata({ extra: '[{"name":"cut' }, "extra"), null);
});
