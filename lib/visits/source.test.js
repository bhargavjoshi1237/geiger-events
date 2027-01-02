import assert from "node:assert/strict";
import { test } from "node:test";

import { deviceOf, sourceOf } from "./source.js";

const from = (referrer, query = "") => {
  const s = sourceOf({ referrer, query, ownHost: "geiger.studio" });
  return [s.channel, s.source];
};

test("the page before this one names the source", () => {
  assert.deepEqual(from(""), ["Direct", "Direct"]);
  assert.deepEqual(from("https://www.geiger.studio/events"), ["Direct", "Direct"]);
  assert.deepEqual(from("https://www.google.co.uk/"), ["Search", "Google"]);
  assert.deepEqual(from("https://l.instagram.com/?u=x"), ["Social", "Instagram"]);
  assert.deepEqual(from("https://t.co/abc"), ["Social", "X"]);
  assert.deepEqual(from("https://mail.google.com/mail"), ["Email", "Gmail"]);
  assert.deepEqual(from("https://blog.example.com/post"), ["Other websites", "blog.example.com"]);
  assert.deepEqual(from("https://nott.co/x"), ["Other websites", "nott.co"]);
  assert.deepEqual(from("javascript:alert(1)"), ["Direct", "Direct"]);
});

test("link tags win over the referrer, and paid clicks are ads", () => {
  assert.deepEqual(from("https://www.google.com/", "?utm_source=spring-mail&utm_medium=email&utm_campaign=Early"), ["Email", "spring-mail"]);
  assert.deepEqual(from("https://www.google.com/", "?gclid=1"), ["Ads", "Google"]);
  assert.deepEqual(from("", "?utm_source=facebook&utm_medium=cpc"), ["Ads", "Facebook"]);
  assert.deepEqual(from("", "?utm_source=poster"), ["Tagged link", "poster"]);
  assert.equal(sourceOf({ query: "?utm_source=a&utm_campaign=%3Cb%3E%0Ax" }).campaign, "bx");
});

test("devices", () => {
  assert.equal(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile"), "phone");
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 16; SM-X200)"), "tablet");
  assert.equal(deviceOf("Mozilla/5.0 (Windows NT 10.0)"), "computer");
});
