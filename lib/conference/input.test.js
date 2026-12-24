import assert from "node:assert/strict";
import test from "node:test";

import { cleanLink, leadInput, paperInput, partnerInput, reviewerInput, reviewInput, speakerInput } from "./input.js";

test("a review is a whole score from 1 to 5 and a comment, nothing else", () => {
  for (const score of [0, 6, 2.5, "x", null, undefined]) assert.ok(reviewInput({ score }).error);
  assert.deepEqual(reviewInput({ score: "4", comment: " Good ", reviewer_id: "x", paper_id: "y" }), { values: { score: 4, comment: "Good" } });
});

test("a reviewer needs a name and a real address", () => {
  assert.equal(reviewerInput({ name: "", email: "a@b.co" }).field, "name");
  assert.equal(reviewerInput({ name: "Grace", email: "nope" }).field, "email");
  assert.deepEqual(reviewerInput({ name: " Grace ", email: "GRACE@x.test", project_id: "p" }), { values: { name: "Grace", email: "grace@x.test" } });
});

test("a speaker can't change what belongs to the team", () => {
  const out = speakerInput({ bio: " Hi ", status: "Confirmed", featured: true, email: "other@x.test", portalRev: 9, speakerIds: ["x"], notes: "x" });
  assert.deepEqual(out, { bio: "Hi" });
});

test("a partner can't change its amount, benefits, booth or team notes", () => {
  assert.deepEqual(partnerInput({ amount: 1, benefits: ["VIP"], packageId: "p", eventId: "e", contactEmail: "x@y.z", website: "acme.test" }), { website: "https://acme.test" });
});

test("only fields that were sent are touched, and an emptied one is saved empty", () => {
  assert.deepEqual(speakerInput({ phone: "" }), { phone: "" });
  assert.deepEqual(speakerInput({}), {});
});

test("links that could run code are dropped", () => {
  for (const bad of ["javascript:alert(1)", " JAVASCRIPT:alert(1)", "data:text/html,x", "blob:x", "nodots", ""]) assert.equal(cleanLink(bad), "");
  assert.equal(cleanLink("example.com/a"), "https://example.com/a");
  assert.deepEqual(partnerInput({ resources: [{ label: "Deck", url: "acme.test/deck.pdf" }, { label: "Bad", url: "javascript:1" }, null] }).resources, [{ label: "Deck", url: "https://acme.test/deck.pdf" }]);
});

test("a proposal needs a title, an abstract, a name, an address and a real track", () => {
  const good = { title: "T", abstract: "A".repeat(50), authorName: "Ada", email: "ADA@x.test", track: "Web", format: "Keynote" };
  assert.equal(paperInput(good, { tracks: ["Web"] }).values.email, "ada@x.test");
  assert.equal(paperInput(good, { tracks: ["Web"] }).values.format, "Talk");
  for (const [field, value] of [["title", ""], ["abstract", "short"], ["authorName", " "], ["email", "nope"], ["track", "Other"]]) assert.equal(paperInput({ ...good, [field]: value }, { tracks: ["Web"] }).field, field);
});

test("sharing details needs a name and an address, and keeps nothing extra", () => {
  assert.equal(leadInput({ name: "", email: "a@b.co" }).error, "Enter your name.");
  assert.deepEqual(leadInput({ name: "Ada", email: "A@b.co", admin: true }), { name: "Ada", contact: { email: "a@b.co" } });
});
