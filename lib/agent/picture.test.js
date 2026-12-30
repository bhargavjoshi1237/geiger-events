import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";

import { coloursOnBackground, contrast } from "../events/theme.js";
import { readColours, suggestions } from "./picture.js";

const block = (background) => sharp({ create: { width: 60, height: 60, channels: 4, background } });
const stage = await block("#1c0d10").composite([{ input: await sharp({ create: { width: 60, height: 12, channels: 3, background: "#d99a3c" } }).png().toBuffer(), left: 0, top: 0 }]).png().toBuffer();
const white = await block({ r: 0, g: 0, b: 0, alpha: 0 }).composite([{ input: await sharp({ create: { width: 30, height: 10, channels: 3, background: "#ffffff" } }).png().toBuffer(), left: 5, top: 5 }]).png().toBuffer();
const files = { "https://x.example/cover.png": stage, "https://x.example/logo.png": white, "https://x.example/page": Buffer.from("<html>") };
const fetchLink = async (url) => ({ ok: url in files, bytes: files[url] });
const event = (cover, logo) => ({ cover_url: cover, metadata: { pageDesign: { mode: "themed", theme: { logo: { url: logo } } } } });

test("the cover's colours come with pages and buttons that suit them, and a white logo is pointed out", async () => {
  const text = await readColours(event("https://x.example/cover.png", "https://x.example/logo.png"), {}, { fetchLink });
  assert.match(text, /Main colours of the cover picture: #1c0d10 \(very dark red, [78]\d%\), #d[89]9[9a]3[bc] \(orange, \d+%\)/);
  assert.match(text, /Dark page colours that suit it: #[0-9a-f]{6} \(very dark/);
  assert.match(text, /The logo is light, so it only shows on a dark page\./);
  assert.match(await readColours(event("https://x.example/cover.png", "https://x.example/logo.png"), { picture: "logo" }, { fetchLink }), /colours of the logo: #ffffff \(white, 100%\)[\s\S]*only shows on a dark page/);
});

test("no picture, a missing one and something that isn't a picture are said in words", async () => {
  await assert.rejects(readColours(event(null), {}, { fetchLink }), /no cover picture yet/);
  await assert.rejects(readColours(event("https://x.example/gone.png"), {}, { fetchLink }), /Couldn't read the cover picture/);
  await assert.rejects(readColours(event("https://x.example/page"), {}, { fetchLink }), /Couldn't read the cover picture/);
  // A logo that can't be read doesn't get in the way of the cover.
  assert.match(await readColours(event("https://x.example/cover.png", "https://x.example/gone.png"), {}, { fetchLink }), /Main colours/);
});

test("text reads well on every page colour, suggested or not", () => {
  const { dark, light } = suggestions([{ hsl: [350, 0.6, 0.2] }, { hsl: [40, 0.7, 0.55] }, { hsl: [210, 0.9, 0.5] }]);
  for (const bg of [...dark, ...light, "#ffffff", "#000000", "#808080", "#777777", "#ff0000", "#00ff00", "#ffff00", "#2a1215"]) {
    const { text, muted, surface } = coloursOnBackground({ brand: "#0ea5e9" }, bg);
    assert.ok(contrast(text, bg) >= 4.5, `text on ${bg}: ${contrast(text, bg)}`);
    assert.ok(contrast(muted, bg) >= 4.5, `muted on ${bg}: ${contrast(muted, bg)}`);
    assert.notEqual(surface, bg);
  }
});
