import assert from "node:assert/strict";
import test from "node:test";

import { BASE_PALETTES, DEFAULT_THEME, themeForMode } from "./theme.js";

const light = (value) => 0.299 * parseInt(value.slice(1, 3), 16) + 0.587 * parseInt(value.slice(3, 5), 16) + 0.114 * parseInt(value.slice(5, 7), 16);
const apart = (a, b) => Math.abs(light(a) - light(b));

test("the plain theme's button can be read in both modes", () => {
  for (const mode of ["light", "dark"]) {
    const { colors } = themeForMode(DEFAULT_THEME, mode);
    assert.ok(apart(colors.brand, colors.bg) > 100, `${mode}: button on page`);
    assert.ok(apart(colors.brandText, colors.brand) > 100, `${mode}: text on button`);
  }
});

test("a black button turns light on a dark page", () => {
  const theme = { ...DEFAULT_THEME, base: "light", colors: { ...DEFAULT_THEME.colors, ...BASE_PALETTES.light, brand: "#111111", brandText: "#ffffff" } };
  assert.equal(themeForMode(theme, "dark").colors.brand, BASE_PALETTES.dark.text);
});

test("an organiser's own colour stays, with its own text and link", () => {
  const colors = { ...DEFAULT_THEME.colors, brand: "#f43f5e", brandText: "#ffffff", link: "#0ea5e9", brandTo: "#fb7185" };
  const after = themeForMode({ ...DEFAULT_THEME, colors }, "light").colors;
  assert.deepEqual([after.brand, after.brandText, after.link, after.brandTo], ["#f43f5e", "#ffffff", "#0ea5e9", "#fb7185"]);
});
