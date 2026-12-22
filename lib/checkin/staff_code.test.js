import test from "node:test";
import assert from "node:assert/strict";

import { newStaffCode } from "./staff_code.js";

test("staff codes are ten digits and don't repeat", () => {
  const codes = Array.from({ length: 200 }, newStaffCode);
  for (const code of codes) assert.match(code, /^\d{10}$/);
  assert.equal(new Set(codes).size, codes.length);
});
