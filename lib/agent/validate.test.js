import test from "node:test";
import assert from "node:assert/strict";

import { checkInput } from "./validate.js";

const tool = {
  name: "update_thing",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["id"],
    properties: {
      id: { type: "string", maxLength: 10 },
      count: { type: "integer" },
      price: { type: "number" },
      kind: { type: "string", enum: ["a", "b"] },
      on: { type: "boolean" },
      ids: { type: "array", minItems: 1, maxItems: 2, items: { type: "string" } },
      values: { type: "object" },
    },
  },
};
const refused = (input, pattern) => assert.throws(() => checkInput(tool, input), (error) => error.code === "invalid_input" && pattern.test(error.message));

test("a clear value in the wrong type is accepted, an unclear one is refused", () => {
  assert.deepEqual(checkInput(tool, { id: 7, count: "3", price: "2.50", on: "true", values: { any: 1 } }), { id: "7", count: 3, price: 2.5, on: true, values: { any: 1 } });
  assert.deepEqual(checkInput(tool, { id: "x", kind: "B", ids: '["a"]', values: '{"a":1}' }), { id: "x", kind: "b", ids: ["a"], values: { a: 1 } });
  refused({ id: "x", price: "about 25" }, /price must be a number/);
  refused({ id: "x", price: "" }, /price must be a number/);
  refused({ id: "x", count: 2.5 }, /count must be a whole number/);
  refused({ id: "x", on: "yes please" }, /on must be true or false/);
});

test("the refusal says what is allowed", () => {
  refused({}, /needs id/);
  refused({ id: null }, /needs id/);
  refused({ id: "x", kind: "c" }, /kind must be one of: a, b/);
  refused({ id: "x", colour: "red" }, /doesn't take "colour".*id, count/);
  refused({ id: "x", constructor: 1 }, /doesn't take "constructor"/);
  refused({ id: "x".repeat(11) }, /10 characters or fewer/);
  refused({ id: "x", ids: [] }, /at least 1/);
  refused({ id: "x", ids: ["a", "b", "c"] }, /at most 2/);
  refused({ id: "x", ids: "a" }, /ids must be a list/);
});

test("a cut off call and a call that isn't an object are explained", () => {
  refused({ INVALID_JSON: '{"id": "x", "va' }, /cut off/);
  refused("id=x", /takes an object/);
  refused([1], /takes an object/);
});

test("text the database can't store is cleaned", () => {
  assert.deepEqual(checkInput(tool, { id: "a\0b", values: { list: ["x\ud83d"] } }), { id: "ab", values: { list: ["x\ufffd"] } });
});

test("null for something optional means it was left out", () => {
  assert.deepEqual(checkInput(tool, { id: "x", kind: null }), { id: "x" });
});
