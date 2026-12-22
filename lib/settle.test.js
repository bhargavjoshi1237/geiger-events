import test from "node:test";
import assert from "node:assert/strict";
import { putBack, settle } from "./settle.js";

const run = async (result, options = {}) => {
  const calls = [];
  const ok = await settle(Promise.resolve(result), {
    error: "failed",
    undo: () => calls.push("undo"),
    onSaved: (row) => calls.push(row),
    ...options,
  });
  return { ok, calls };
};

test("a refused write is undone and never reported as saved", async () => {
  assert.deepEqual(await run(false), { ok: false, calls: ["undo"] });
  const thrown = [];
  const ok = await settle(Promise.reject(new Error("offline")), { error: "failed", undo: () => thrown.push("undo") });
  assert.equal(ok, false);
  assert.deepEqual(thrown, ["undo"]);
});

test("null is a refused write, a bare void is not", async () => {
  assert.deepEqual(await run(null), { ok: false, calls: ["undo"] });
  assert.deepEqual(await run(undefined), { ok: true, calls: [] });
});

test("an accepted write hands back the saved row", async () => {
  const row = { id: 1 };
  assert.deepEqual(await run(row), { ok: true, calls: [row] });
});

test("putBack restores the original position and never duplicates", () => {
  const [a, b, c] = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(putBack([a, c], b, 1), [a, b, c]);
  assert.deepEqual(putBack([a, b, c], b, 1), [a, b, c]);
  assert.deepEqual(putBack([a], b, -1), [b, a]);
});
