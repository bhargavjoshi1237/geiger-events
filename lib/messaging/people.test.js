import test from "node:test";
import assert from "node:assert/strict";

import { cleanEmail, cleanPhone, countPicked, guestsOfEvent, pickRecipients } from "./people.js";

const person = (over = {}) => ({ contactId: "c", name: "Ada", email: "ada@x.test", phone: "+447700900123", tags: [], consentEmail: true, consentSms: true, ...over });
const skips = (list) => list.map((p) => [p.address, p.skip]);

test("addresses are cleaned the same way every time", () => {
  assert.equal(cleanEmail("  Ada@X.Test "), "ada@x.test");
  assert.equal(cleanEmail("not an address"), "");
  assert.equal(cleanEmail("a@b.test,c@d.test"), "");
  assert.equal(cleanPhone("+44 (0)7700 900123".replace("(0)", "")), "+447700900123");
  assert.equal(cleanPhone("07700 900123", "44"), "+447700900123");
  assert.equal(cleanPhone("07700 900123"), "");
  assert.equal(cleanPhone("0044 7700 900123"), "+447700900123");
});

test("one message per address, however many cards a person has", () => {
  const picked = pickRecipients([person({ name: "" }), person({ email: "ADA@x.test", name: "Ada L" })]);
  assert.deepEqual(skips(picked), [["ada@x.test", ""]]);
  assert.equal(picked[0].person.name, "Ada L");
});

test("blocked people stay out even when another card of theirs isn't blocked", () => {
  assert.deepEqual(skips(pickRecipients([person(), person({ blocked: true })])), [["ada@x.test", "blocked"]]);
});

test("people who opted out are left out with the reason they gave", () => {
  const optouts = new Map([["ada@x.test", "unsubscribed"], ["bob@x.test", "bounced"]]);
  assert.deepEqual(skips(pickRecipients([person(), person({ email: "bob@x.test" }), person({ email: "cat@x.test" })], { optouts })), [
    ["ada@x.test", "unsubscribed"], ["bob@x.test", "bounced"], ["cat@x.test", ""],
  ]);
  // Turning the consent rule off never brings an opted-out person back.
  assert.equal(pickRecipients([person()], { optouts, consentOnly: false })[0].skip, "unsubscribed");
});

test("consent: optional for email, always needed for texts", () => {
  const people = [person({ consentEmail: false, consentSms: false })];
  assert.equal(pickRecipients(people)[0].skip, "no_consent");
  assert.equal(pickRecipients(people, { consentOnly: false })[0].skip, "");
  assert.equal(pickRecipients(people, { channel: "sms", consentOnly: false })[0].skip, "no_consent");
});

test("someone without an address is counted, not lost", () => {
  const picked = pickRecipients([person({ email: "" }), person({ phone: "" })]);
  assert.deepEqual(countPicked(picked), { total: 2, willGet: 1, skipped: 1, reasons: { no_email: 1 } });
  assert.equal(pickRecipients([person({ phone: "123" })], { channel: "sms" })[0].skip, "no_phone");
});

test("an invite skips people who are already going", () => {
  assert.equal(pickRecipients([person()], { alreadyGoing: new Set(["ada@x.test"]) })[0].skip, "already_going");
});

test("guests are picked by where they stand for that one event", () => {
  const guests = [
    { email: "a@x.test", events: [{ eventId: "e1", status: "Confirmed" }, { eventId: "e2", status: "Cancelled" }], contact: { consentEmail: true } },
    { email: "b@x.test", events: [{ eventId: "e1", status: "Cancelled" }] },
    { email: "c@x.test", events: [{ eventId: "e1", status: "Checked-in" }] },
    { email: "d@x.test", events: [{ eventId: "e1", status: "Waitlisted" }] },
  ];
  const emails = (group) => guestsOfEvent(guests, "e1", group).map((p) => p.email);
  assert.deepEqual(emails("going"), ["a@x.test", "c@x.test"]);
  assert.deepEqual(emails("not_arrived"), ["a@x.test"]);
  assert.deepEqual(emails("waitlist"), ["d@x.test"]);
  assert.deepEqual(guestsOfEvent(guests, "e2"), []);
});
