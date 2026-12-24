import assert from "node:assert/strict";
import { test } from "node:test";

import { qrLook } from "./qr_look.js";

const PLAIN = { errorCorrection: "M", showLogo: true, brandColor: "" };

test("a project without settings gets a plain black code", () => {
  for (const stored of [undefined, null, {}, "text"]) assert.deepEqual(qrLook(stored), PLAIN);
});

test("saved settings are used, and ones nothing obeys any more are left out", () => {
  const stored = { size: "large", encode: "url", dynamic: true, errorCorrection: "H", showLogo: false, brandColor: " #1D4ED8 " };
  assert.deepEqual(qrLook(stored), { errorCorrection: "H", showLogo: false, brandColor: "#1D4ED8" });
});

test("a color that would break the code prints black", () => {
  for (const brandColor of ["blue", "#12", "#12345g", "1D4ED8", "#ffffff", "#ffee00", '#111111"/><script>', 123456, null]) assert.equal(qrLook({ brandColor }).brandColor, "", String(brandColor));
});
