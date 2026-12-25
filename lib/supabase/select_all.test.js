import test from "node:test";
import assert from "node:assert/strict";

import { selectAllById } from "./select_all.js";

const table = (count) => Array.from({ length: count }, (_, i) => ({ id: String(i).padStart(4, "0") }));

// Answers like PostgREST: filters, sorts by id, then limits.
function source(rows, { failOnPage = 0 } = {}) {
  const pages = [];
  const build = () => {
    let after = "";
    return {
      gt(column, value) { assert.equal(column, "id"); after = value; return this; },
      order(column) { assert.equal(column, "id"); return this; },
      async limit(n) {
        pages.push(after);
        if (pages.length === failOnPage) return { data: null, error: { message: "timeout" } };
        return { data: rows.filter((r) => r.id > after).slice(0, n), error: null };
      },
    };
  };
  return { build, pages };
}

test("reads every row once, starting each page after the last id", async () => {
  const rows = table(25);
  const { build, pages } = source(rows);
  const { data, error } = await selectAllById(build, { page: 10 });
  assert.equal(error, null);
  assert.deepEqual(data, rows);
  assert.deepEqual(pages, ["", "0009", "0019"]);
});

test("stops after an empty page when the last one was exactly full", async () => {
  const { build, pages } = source(table(20));
  const { data } = await selectAllById(build, { page: 10 });
  assert.equal(data.length, 20);
  assert.equal(pages.length, 3);
});

test("an empty table is an empty list", async () => {
  assert.deepEqual(await selectAllById(source([]).build), { data: [], error: null });
});

test("a failed page fails the whole read instead of returning part of it", async () => {
  const { data, error } = await selectAllById(source(table(25), { failOnPage: 2 }).build, { page: 10 });
  assert.equal(data, null);
  assert.equal(error.message, "timeout");
});
