import assert from "node:assert/strict";
import test from "node:test";

import { latestExpiry } from "./entitlements.js";

test("a membership with no end date stays that way beside one that ends", () => {
  assert.equal(latestExpiry(null, "2027-01-01T00:00:00Z"), null);
  assert.equal(latestExpiry("2027-01-01T00:00:00Z", null), null);
  assert.equal(latestExpiry("2027-01-01T00:00:00Z", "2026-01-01T00:00:00Z"), "2027-01-01T00:00:00Z");
});
