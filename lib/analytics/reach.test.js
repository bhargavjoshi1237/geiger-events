import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "./sql_harness.js";

const options = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openHarness();
});
after(async () => {
  await h?.db.close();
});
const own = (name, args = {}) => h.call(h.U.owner, name, { p_project: h.PROJECT, ...args });
const adder = (base) => (table, fields) => {
  const keys = Object.keys(fields);
  const values = keys.map((k) => (fields[k] && typeof fields[k] === "object" ? JSON.stringify(fields[k]) : fields[k]));
  return base.one(`insert into events.${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, values).then((r) => r.id);
};
const add = (table, fields) => adder(h)(table, fields);

test("sponsors: what was paid and the leads captured, matched by name or by record", options, async () => {
  const id = await h.event({ metadata: { payments: { currency: "eur" } } });
  const sponsor = "99999999-9999-4999-8999-999999999991";
  await h.db.query("insert into events.event_sponsorship (event_id, spots) values ($1, $2)", [
    id,
    JSON.stringify([
      {
        id: "s1",
        name: "Gold",
        quantity: 2,
        fills: [
          { sponsorId: sponsor, amount: 5000, status: "confirmed", sponsor: { name: "Acme" } },
          { amount: "1000", status: "pending", sponsor: { name: "Beta" } },
        ],
      },
    ]),
  ]);
  const lead = (exhibitor, ref) =>
    add("checkin_leads", { event_id: id, project_id: h.PROJECT, exhibitor, exhibitor_ref: ref, attendee_ref: crypto.randomUUID(), attendee_name: "Ana", captured_at: "2026-12-01T10:00:00Z" });
  await lead("Acme Ltd", `sponsor:${sponsor}`);
  await lead("ACME", null);
  await lead("Coffee Cart", null);
  const r = await own("report_sponsors");
  assert.deepEqual(
    r.sponsors.map((s) => [s.name, s.sponsorship, s.pending, s.leads]),
    [
      ["Acme", 5000, 0, 2],
      ["Coffee Cart", 0, 0, 1],
      ["Beta", 0, 1000, 0],
    ],
  );
  assert.deepEqual(r.money, [{ currency: "eur", confirmed: 5000, pending: 1000, booths: 0 }]);
  assert.deepEqual([r.leads, r.count, r.spots], [3, 2, { total: 2, filled: 2 }]);
});

test("audience: choice answers are counted, health answers are left out", options, async () => {
  const questions = [
    { id: "q1", label: "Team", type: "select", options: ["Red", "Blue"] },
    { id: "q2", label: "Allergies", type: "select" },
    { id: "q3", label: "Why?", type: "text" },
  ];
  const id = await h.event({ metadata: { questions } });
  for (const [email, team] of [
    ["a@example.test", "Red"],
    ["b@example.test", "Red"],
    ["c@example.test", "Blue"],
  ]) {
    await add("registrations", { event_id: id, project_id: h.PROJECT, name: email, email, status: "Confirmed", party_size: 2, answers: { Team: team, Allergies: "Nuts", "Why?": "Because" } });
  }
  await add("registrations", { event_id: id, project_id: h.PROJECT, name: "d", email: "d@example.test", status: "Declined", answers: { Team: "Blue" } });
  const r = await own("report_audience", { p_event: id });
  assert.deepEqual(r.questions, [{ label: "Team", answered: 3, answers: [{ answer: "Red", people: 2 }, { answer: "Blue", people: 1 }] }]);
  assert.equal(r.people, 6);
  assert.equal(r.guests, 3);
  assert.ok(!JSON.stringify(r).includes("Nuts"));
});

test("engagement counts guests' own activity and leaves the team's out", options, async () => {
  const id = await h.event();
  const channel = await add("chat_channels", { project_id: h.PROJECT, event_id: id, name: "Lobby" });
  for (const kind of ["member", "member", "organiser"]) {
    await add("chat_messages", { channel_id: channel, sender_kind: kind, author_name: "x", body: "hi", created_at: "2026-12-01T10:00:00Z" });
  }
  await add("checkin_attendance", { event_id: id, project_id: h.PROJECT, status: "in", method: "qr", session_id: "s1", party_size: 3, checked_in_at: "2026-12-01T10:30:00Z" });
  const r = await own("report_engagement", { p_event: id });
  assert.deepEqual(r.totals, { chat: 2, session: 1 });
  assert.deepEqual(r.sessions, [{ name: "Session", event: "Event", people: 3 }]);
  assert.deepEqual(r.channels, [{ name: "Lobby", event: "Event", messages: 2 }]);
});

test("the pace lists only events still to come, and leaves refunded orders out", options, async () => {
  const soon = (await h.one("select (current_date + 20)::text as d")).d;
  const next = await h.event({ name: "Next", event_date: soon });
  await h.event({ name: "Past", event_date: "2020-01-01" });
  await h.event({ name: "Hidden", event_date: soon, status: "Draft" });
  await h.order({ event_id: next, total: 20, quantity: 2 });
  await h.order({ event_id: next, total: 10, refunded_total: 10 });
  const { events } = await own("report_pace");
  const mine = events.filter((e) => ["Next", "Past", "Hidden"].includes(e.name));
  assert.deepEqual(mine.map((e) => [e.name, e.days]), [["Next", [{ day: "2026-12-10", currency: "usd", tickets: 2, orders: 1, net: 20 }]]]);
});

test("overview: a buyer who also registered is one sign-up, and money is net and per currency", options, async () => {
  // Its own empty database, so the totals are only what this test adds.
  const fresh = await openHarness();
  try {
    const put = adder(fresh);
    const id = await fresh.event({ capacity: 10 });
    const now = new Date().toISOString();
    await fresh.order({ event_id: id, total: 30, refunded_total: 10, quantity: 3, created_at: now });
    await fresh.order({ event_id: id, total: 5, buyer_email: "old@example.test", created_at: "2026-01-05T12:00:00Z", metadata: { currency: "eur" } });
    for (const [email, status] of [
      ["ana@example.test", "Confirmed"],
      ["rsvp@example.test", "Confirmed"],
      ["wait@example.test", "Waitlisted"],
    ]) {
      await put("registrations", { event_id: id, project_id: fresh.PROJECT, name: email, email, status, created_at: now });
    }
    const r = await fresh.call(fresh.U.owner, "report_overview", { p_project: fresh.PROJECT });
    assert.equal(r.signups, 6);
    assert.equal(r.expected, 5);
    assert.deepEqual(r.money, [{ currency: "usd", gross: 30, net: 20 }, { currency: "eur", gross: 5, net: 5 }]);
    assert.deepEqual(r.spans.now.money, [{ currency: "usd", net: 20 }]);
    assert.deepEqual(r.waitlist, { people: 1, events: 1 });
    assert.equal(r.weeks.length, 12);
    assert.equal(r.events[0].tickets, 4);
    assert.ok((await fresh.call(fresh.U.outsider, "report_overview", { p_project: fresh.PROJECT })).error);
  } finally {
    await fresh.db.close();
  }
});
