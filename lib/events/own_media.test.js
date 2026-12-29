import test from "node:test";
import assert from "node:assert/strict";

import { isOwnMedia } from "./own_media.js";

test("only files in the event's own folder are its own", () => {
  assert.equal(isOwnMedia("new", "events/new/ana.jpg"), true);
  assert.equal(isOwnMedia("new", "events/new/fonts/title.woff2"), true);
  assert.equal(isOwnMedia("new", "events/old/ana.jpg"), false);
  assert.equal(isOwnMedia("new", "events/newer/ana.jpg"), false);
  assert.equal(isOwnMedia("new", "badges/new/ana.jpg"), false);
  assert.equal(isOwnMedia("new", null), false);
  assert.equal(isOwnMedia(undefined, "events/undefined/ana.jpg"), false);
});
