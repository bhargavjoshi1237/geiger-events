import assert from "node:assert/strict";
import test from "node:test";

import { isBlockedHost } from "./url_safety.js";

test("addresses inside a private network are refused", () => {
  for (const host of ["localhost", "10.0.0.5", "[fd12:3456::1]", "[fe80::1]", "[::1]", "intranet", ""]) assert.equal(isBlockedHost(host), true, host);
  for (const host of ["example.com", "[2606:4700::1111]"]) assert.equal(isBlockedHost(host), false, host);
});
