import assert from "node:assert/strict";
import test from "node:test";

import { defaultEffects, isDefaultEffects } from "./effects.js";

test("a plain badge has no effects, and every slider has a number", () => {
  const plain = defaultEffects();
  assert.equal(isDefaultEffects(plain), true);
  for (const key of ["finishStrength", "sheenAngle", "glowStrength", "glowSpread", "emboss", "vignette", "grain"]) assert.equal(Number.isFinite(plain[key]), true, key);
});

test("picking a finish or a glow colour shows at once", () => {
  assert.equal(isDefaultEffects({ ...defaultEffects(), finish: "foil" }), false);
  assert.equal(isDefaultEffects({ ...defaultEffects(), glowColor: "#39ff14" }), false);
});
