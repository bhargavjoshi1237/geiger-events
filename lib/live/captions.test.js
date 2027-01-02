import assert from "node:assert/strict";
import test from "node:test";

import { countWords, mediaFile, plainWords, toVtt } from "./captions.js";

const SRT = "1\r\n00:00:01,000 --> 00:00:02,500\r\nHello, everyone.\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>Welcome</i> back,\r\nfriends.\r\n";

test("an srt file becomes WebVTT and keeps commas in speech", () => {
  const { vtt } = toVtt(SRT);
  assert.ok(vtt.startsWith("WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHello, everyone."));
  assert.equal(plainWords(vtt), "Hello, everyone. Welcome back, friends.");
  assert.equal(countWords(plainWords(vtt)), 5);
});

test("a WebVTT file is kept, anything else is refused", () => {
  const given = "WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nHi";
  assert.equal(toVtt(given).vtt, `${given}\n`);
  assert.ok(toVtt("just some text").error);
  assert.ok(toVtt("").error);
  assert.ok(toVtt("x".repeat(2_000_001)).error);
});

test("only direct https files can be captioned", () => {
  assert.equal(mediaFile("https://cdn.example.com/talk.mp4?sig=1"), "https://cdn.example.com/talk.mp4?sig=1");
  assert.equal(mediaFile("http://cdn.example.com/talk.mp4"), "");
  assert.equal(mediaFile("https://youtu.be/abc"), "");
  assert.equal(mediaFile("nonsense"), "");
});
