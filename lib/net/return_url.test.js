import assert from "node:assert/strict";
import test from "node:test";

import { ownBaseUrl, ownReturnUrl } from "./return_url.js";

const request = (origin) =>
  new Request("https://geigerevents.vercel.app/events/api/checkout", { headers: origin ? { origin } : {} });

test("only our own sites are accepted in production", (t) => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => {
    process.env.NODE_ENV = before;
  });

  for (const ok of [
    "https://geiger.studio/events/e/1",
    "https://acme.geiger.studio/events/e/1",
    "https://geigerevents.vercel.app/events/members",
  ]) {
    assert.equal(ownReturnUrl(request(), ok), ok);
  }
  for (const bad of [
    "https://evil.example/",
    "https://geiger.studio.evil.example/",
    "https://evilgeiger.studio/",
    "http://geiger.studio/",
    "https://geiger.studio@evil.example/",
    "https://user:pass@geiger.studio/",
    "javascript:alert(1)",
    "",
    null,
  ]) {
    assert.equal(ownReturnUrl(request(), bad), null, String(bad));
  }

  assert.match(ownBaseUrl(request("https://geiger.studio")), /^https:\/\/geiger\.studio/);
  assert.match(ownBaseUrl(request("https://evil.example")), /^https:\/\/geigerevents\.vercel\.app/);
  assert.match(ownBaseUrl(request()), /^https:\/\/geigerevents\.vercel\.app/);
});
