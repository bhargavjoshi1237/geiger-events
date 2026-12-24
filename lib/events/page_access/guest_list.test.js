import assert from "node:assert/strict";
import test from "node:test";

import { parseGuestList } from "./guest_list.js";

test("reads names and addresses the way people paste them", () => {
  const { people, bad } = parseGuestList('Ana Diaz <ANA@x.com>, bo@y.com\n"Cy Lee" <cy@z.co.uk>; Dee Fox dee@w.org');
  assert.deepEqual(people, [
    { email: "ana@x.com", name: "Ana Diaz" },
    { email: "bo@y.com", name: "" },
    { email: "cy@z.co.uk", name: "Cy Lee" },
    { email: "dee@w.org", name: "Dee Fox" },
  ]);
  assert.deepEqual(bad, []);
});

test("drops repeats and reports what isn't an address", () => {
  const { people, bad } = parseGuestList("a@b.co, A@B.co, nope, x@y, <script>@x.com");
  assert.deepEqual(people.map((p) => p.email), ["a@b.co"]);
  assert.deepEqual(bad, ["nope", "x@y", "<script>@x.com"]);
});
