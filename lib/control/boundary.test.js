import test from "node:test";
import assert from "node:assert/strict";

import { eventCutoff } from "./boundary.js";

test("the event cutoff is UTC today minus one day", () => {
  assert.equal(eventCutoff(new Date("2026-11-08T00:30:00Z")), "2026-11-07");
});
