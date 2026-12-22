import test from "node:test";
import assert from "node:assert/strict";

import { emailPattern } from "./email_pattern.js";

test("addresses can't act as wildcards for someone else's", () => {
  assert.equal(emailPattern("john_doe@example.com"), "john\\_doe@example.com");
  assert.equal(emailPattern(" *@* "), "\\*@\\*");
  assert.equal(emailPattern("100%@example.com"), "100\\%@example.com");
  assert.equal(emailPattern(null), "");
});
