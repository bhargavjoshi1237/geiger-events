import test from "node:test";
import assert from "node:assert/strict";

import { fillTags, hasContent, mergeValues, renderEmail, renderText, smsSegments, unknownTags } from "./render.js";

const values = mergeValues({ name: "Ada <b>Lovelace</b>", email: "ada@x.test", event: { name: "Gala" }, eventUrl: "https://ex.test/e/1" });

test("tags fall back to their own text, then to nothing", () => {
  assert.equal(fillTags("Hi {{first_name|friend}}, {{ ticket_type }}!", { first_name: "" }), "Hi friend, !");
  assert.equal(fillTags("Hi {{first_name|friend}}", { first_name: "Sam" }), "Hi Sam");
  assert.deepEqual(unknownTags({ subject: "{{frist_name}} {{email}}", blocks: [{ type: "text", text: "{{nope}}" }] }), ["{{frist_name}}", "{{nope}}"]);
});

test("a person's own details can't add markup or links to the email", () => {
  const { html } = renderEmail({ content: { subject: "x", body: "Hi {{full_name}}" }, values: { ...values, full_name: "[win](https://evil.test) <script>" } });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes('href="https://evil.test"'));
});

test("links are tracked by position and unsafe ones are dropped", () => {
  const { html, links } = renderEmail({
    content: { subject: "s", blocks: [{ type: "text", text: "See https://a.test/x. Again [here](https://a.test/x) or [bad](javascript:alert(1))" }, { type: "button", label: "Go", url: "{{event_link}}" }] },
    values, urls: { go: (i) => `https://app.test/go?l=${i}`, unsubscribe: "https://app.test/u" },
  });
  assert.deepEqual(links, ["https://a.test/x", "https://ex.test/e/1"]);
  assert.ok(html.includes("https://app.test/go?l=1"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(html.includes("https://app.test/u"));
});

test("a block for one tag is only shown to people with it", () => {
  const content = { subject: "s", blocks: [{ type: "text", text: "Everyone" }, { type: "text", text: "Just VIPs", onlyTag: "VIP" }] };
  assert.ok(!renderEmail({ content, values }).html.includes("Just VIPs"));
  assert.ok(renderEmail({ content, values, tags: ["vip"] }).html.includes("Just VIPs"));
});

test("a text always says how to stop, once", () => {
  assert.equal(renderText({ content: { body: "Doors at 7" } }), "Doors at 7\nReply STOP to opt out.");
  assert.equal(renderText({ content: { body: "Doors at 7. Text STOP to end." } }), "Doors at 7. Text STOP to end.");
});

test("text parts are counted the way carriers bill them", () => {
  assert.equal(smsSegments("a".repeat(160)).segments, 1);
  assert.equal(smsSegments("a".repeat(161)).segments, 2);
  assert.equal(smsSegments("🎉".repeat(36)).segments, 2);
  assert.equal(hasContent({ body: "  " }), false);
  assert.equal(hasContent({ blocks: [{ type: "button", label: "Go", url: "" }] }), false);
});
