import assert from "node:assert/strict";
import test from "node:test";

import { answerText, enquiryInput, enquiryRecipient } from "./enquiry.js";

const spots = [
  { id: "s1", name: "Gold", price: 5000, quantity: 1, open: true, fills: [] },
  { id: "s2", name: "Secret", price: 1, quantity: 1, open: false, fills: [] },
];
const meta = (page = {}) => ({ sponsorship: { spots }, sponsorshipPage: { enabled: true, formEnabled: true, ...page } });
const values = { company: "Acme", contactName: "Ada", email: "ADA@acme.test" };

test("an enquiry keeps the spot's own name and a lower-case address", () => {
  const { values: saved } = enquiryInput({ values, spotId: "s1", status: "won", sponsor_id: "x" }, meta());
  assert.deepEqual(saved, { spot_id: "s1", spot_name: "Gold", company: "Acme", contact_name: "Ada", email: "ada@acme.test", answers: [] });
});

test("a private or made-up spot isn't recorded", () => {
  for (const spotId of ["s2", "nope", null]) assert.equal(enquiryInput({ values, spotId }, meta()).values.spot_id, null);
});

test("a closed page or form takes nothing", () => {
  for (const page of [{ enabled: false }, { formEnabled: false }]) assert.equal(enquiryInput({ values }, meta(page)).closed, true);
  assert.equal(enquiryInput({ values }, {}).closed, true);
});

test("what the form asks for has to be there", () => {
  assert.match(enquiryInput({ values: { ...values, company: " " } }, meta()).error, /Company/);
  assert.ok(enquiryInput({ values: { ...values, email: "nope" } }, meta()).error);
  assert.ok(enquiryInput({}, meta()).error);
  const asks = meta({ consent: "I agree", fields: [{ id: "q1", label: "Budget", type: "text", required: true }] });
  assert.match(enquiryInput({ values, consent: true }, asks).error, /Budget/);
  assert.match(enquiryInput({ values: { ...values, q1: "10k" } }, asks).error, /tick the box/);
  assert.deepEqual(enquiryInput({ values: { ...values, q1: "10k", extra: "x" }, consent: true }, asks).values.answers, [{ id: "q1", label: "Budget", value: "10k" }]);
});

test("the organizer is told at the sponsor address, else support, else whoever made the event", () => {
  const all = { sponsorshipPage: { contactEmail: "partners@x.test" }, payments: { supportEmail: "help@x.test" } };
  assert.equal(enquiryRecipient(all, "me@x.test"), "partners@x.test");
  assert.equal(enquiryRecipient({ ...all, sponsorshipPage: { contactEmail: "not an address" } }, "me@x.test"), "help@x.test");
  assert.equal(enquiryRecipient({}, "me@x.test"), "me@x.test");
  assert.equal(enquiryRecipient(null, ""), "");
});

test("answers read as words", () => {
  assert.deepEqual([answerText(true), answerText(false), answerText(" 5 "), answerText(null)], ["Yes", "No", "5", ""]);
});
