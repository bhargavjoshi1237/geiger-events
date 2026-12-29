import test from "node:test";
import assert from "node:assert/strict";

import { must } from "./scope.js";

test("an unfinished draft checklist is a clear 409, not a server error", () => {
  assert.throws(() => must({ data: null, error: { code: "DC001", message: "raised" } }, "event.update"), (e) => e.status === 409 && e.code === "draft_unchecked");
});

test("a refused write is still a 403 and a good one returns its data", () => {
  assert.throws(() => must({ data: null, error: { code: "42501", message: "no" } }, "event.update"), (e) => e.status === 403);
  assert.deepEqual(must({ data: { id: 1 }, error: null }, "event.update"), { id: 1 });
});
