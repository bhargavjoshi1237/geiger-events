import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
let event;
before(async () => {
  if (!harnessPath) return;
  h = await openHarness();
  event = await h.event();
});
after(async () => { await h?.db.close(); });

const DAY = 86_400_000;
const soon = (ms) => new Date(Date.now() + ms).toISOString();
const insert = async (table, fields) => {
  const keys = Object.keys(fields);
  return (await h.one(`insert into events.${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, Object.values(fields))).id;
};
const record = ({ config = {}, ...rest } = {}) => insert("conference_records", { project_id: h.PROJECT, module: "recording", name: "Keynote", status: "Published", ...rest, config: JSON.stringify({ eventId: event, videoUrl: "https://youtu.be/x", ...config }) });
const webinar = ({ config = {}, ...rest } = {}) => record({ module: "webinar", name: "Webinar", status: "Scheduled", starts_at: soon(DAY), ...rest, config: { joinUrl: "https://zoom.us/j/1", ...config } });
const purchase = async (recordId, fields = {}) => {
  const kind = (await h.one("select module from events.conference_records where id = $1", [recordId])).module;
  return insert("room_purchases", { project_id: h.PROJECT, event_id: event, record_id: recordId, item_name: "Keynote", item_kind: kind, buyer_email: "ada@buyer.test", buyer_name: "Ada", kind: "buy", amount_minor: 1200, currency: "usd", ...fields });
};
let n = 0;
const book = (id, { intent = `pi_${(n += 1)}`, amount = 1200, currency = "usd" } = {}) =>
  h.call("service", "book_room_purchase", { p_purchase: id, p_session: `cs_${intent}`, p_intent: intent, p_account: "acct_1", p_channel: "connected", p_amount_minor: amount, p_currency: currency }).then((out) => ({ out, intent }));
const refund = (intent, minor) => h.call("service", "refund_room_purchase", { p_intent: intent, p_refunded_minor: minor });
const row = (id) => h.one("select * from events.room_purchases where id = $1", [id]);
const placed = async (room, email = "ada@buyer.test") => (await h.one("select count(*)::int as n from events.room_places where room_id = $1 and email = $2", [room, email])).n;
const days = (from, to) => Math.round((new Date(to) - new Date(from)) / DAY);

test("one payment books one purchase, however often it is reported", sql, async () => {
  const id = await purchase(await record());
  const { out, intent } = await book(id);
  assert.equal(out, "booked");
  assert.equal((await book(id, { intent })).out, "already");
  assert.equal((await book(id)).out, "other");
  const q = await row(id);
  assert.deepEqual([q.status, q.expires_at, q.stripe_payment_intent_id, q.stripe_account], ["paid", null, intent, "acct_1"]);
  assert.equal((await book("00000000-0000-4000-8000-00000000dead")).out, "missing");
});

test("a rental ends after its days, counted from the payment or the start", sql, async () => {
  const film = await purchase(await record(), { kind: "rent", rent_days: 3 });
  await book(film);
  let q = await row(film);
  assert.equal(days(q.paid_at, q.expires_at), 3);

  const room = await record({ module: "room", status: "Offline", starts_at: soon(10 * DAY), config: { watchUrl: "https://youtu.be/x" } });
  const later = await purchase(room, { kind: "rent", rent_days: 2 });
  await book(later);
  q = await row(later);
  assert.equal(days(q.paid_at, q.expires_at), 12);
  // The start moves, and the rental moves with it.
  await h.db.query("update events.conference_records set starts_at = $2 where id = $1", [room, soon(20 * DAY)]);
  q = await row(later);
  assert.equal(days(q.paid_at, q.expires_at), 22);
});

test("the wrong amount, a deleted, hidden or finished room and a second purchase are sent back", sql, async () => {
  const film = await record();
  const returned = async (recordId, paid) => {
    const id = await purchase(recordId);
    const { out } = await book(id, paid);
    assert.equal((await row(id)).status, out === "returned" ? "returned" : "paid");
    return out;
  };
  assert.equal(await returned(film, { amount: 1 }), "returned");
  assert.equal(await returned(film, { currency: "eur" }), "returned");
  assert.equal(await returned(await record({ status: "Draft" })), "returned");
  assert.equal(await returned(await record({ module: "simulive", status: "Ended" })), "returned");
  assert.equal(await returned(await webinar({ status: "Cancelled" })), "returned");
  assert.equal(await returned(await webinar({ starts_at: soon(-2 * DAY), ends_at: soon(-DAY) })), "returned");
  assert.equal(await returned(await webinar({ starts_at: soon(-2 * DAY), ends_at: soon(-DAY), config: { replayUrl: "https://youtu.be/y" } })), "booked");
  const gone = await record();
  const id = await purchase(gone);
  await h.db.query("update events.conference_records set deleted_at = now() where id = $1", [gone]);
  assert.equal((await book(id)).out, "returned");

  assert.equal(await returned(film), "booked");
  assert.equal(await returned(film), "returned");
  // Renting something already owned is no use; buying something rented is.
  const rented = await record();
  const first = await purchase(rented, { kind: "rent", rent_days: 3 });
  assert.equal((await book(first)).out, "booked");
  assert.equal((await book(await purchase(rented, { kind: "rent", rent_days: 3 }))).out, "returned");
  assert.equal((await book(await purchase(rented))).out, "booked");
  assert.equal((await book(await purchase(rented, { kind: "rent", rent_days: 3 }))).out, "returned");
  // Once a rental is over it can be rented again.
  const again = await record();
  const over = await purchase(again, { kind: "rent", rent_days: 1 });
  await book(over);
  await h.db.query("update events.room_purchases set expires_at = now() - interval '1 minute' where id = $1", [over]);
  assert.equal((await book(await purchase(again, { kind: "rent", rent_days: 1 }))).out, "booked");
});

test("a webinar buyer gets a place, and a full one sends the money back", sql, async () => {
  const room = await webinar({ config: { capacity: 1 } });
  const mine = await purchase(room);
  const { out, intent } = await book(mine);
  assert.deepEqual([out, await placed(room)], ["booked", 1]);
  const late = await purchase(room, { buyer_email: "late@buyer.test" });
  assert.equal((await book(late)).out, "returned");
  assert.equal(await placed(room, "late@buyer.test"), 0);
  assert.equal(await refund(intent, 1200), "ended");
  assert.equal(await placed(room), 0);
});

test("refunds add up and only the whole amount ends the access", sql, async () => {
  const id = await purchase(await record());
  const { intent } = await book(id);
  assert.equal(await refund(intent, 300), "part");
  assert.equal(await refund(intent, 300), "unchanged");
  assert.equal((await row(id)).status, "paid");
  assert.equal(await refund(intent, 1200), "ended");
  assert.equal(await refund(intent, 1200), "unchanged");
  assert.deepEqual([(await row(id)).status, Number((await row(id)).refunded_minor)], ["refunded", 1200]);
  assert.equal(await refund("pi_nobody", 1200), null);
});

test("someone with a ticket keeps the webinar place when the purchase is refunded", sql, async () => {
  const room = await webinar();
  await h.order({ event_id: event, buyer_email: "both@buyer.test", total: 20 });
  const id = await purchase(room, { buyer_email: "both@buyer.test" });
  const { intent } = await book(id);
  assert.equal(await refund(intent, 1200), "ended");
  assert.equal(await placed(room, "both@buyer.test"), 1);
});

test("only the project's team reads purchases, and only the server writes them", sql, async () => {
  const id = await purchase(await record());
  const seen = async (who) => {
    const rows = await h.as(who, "select id from events.room_purchases where id = $1", [id]);
    return rows.error ? rows.code : rows.length;
  };
  assert.equal(await seen(h.U.owner), 1);
  assert.equal(await seen(h.U.outsider), 0);
  assert.equal(await seen(null), "42501");
  for (const who of [h.U.owner, h.U.outsider, null]) {
    assert.equal((await h.as(who, "update events.room_purchases set status = 'paid' where id = $1", [id])).code, "42501");
    assert.equal((await h.as(who, "insert into events.room_purchases (project_id, item_kind, buyer_email, kind, amount_minor, currency, status) values ($1, 'room', 'x@y.test', 'buy', 1, 'usd', 'paid')", [h.PROJECT])).code, "42501");
    assert.equal((await h.as(who, "delete from events.room_purchases where id = $1", [id])).code, "42501");
    assert.equal((await h.call(who, "book_room_purchase", { p_purchase: id, p_session: "cs", p_intent: "pi_x", p_account: "a", p_channel: "connected", p_amount_minor: 1200, p_currency: "usd" })).code, "42501");
    assert.equal((await h.call(who, "refund_room_purchase", { p_intent: "pi_x", p_refunded_minor: 1 })).code, "42501");
  }
});

test("a privacy request covers purchases and keeps the amounts", sql, async () => {
  const found = await h.one("select cond, erase from events.person_sources() where tbl = 'room_purchases'");
  assert.ok(found);
  assert.ok((await h.one("select count(*)::int as n from events.person_sources()")).n > 5);
  const id = await purchase(await record(), { buyer_email: "gone@buyer.test", buyer_name: "Gone" });
  await h.db.query(`update events.room_purchases t set ${found.erase} where ${found.cond}`, [h.PROJECT, "gone@buyer.test"]);
  const q = await row(id);
  assert.deepEqual([q.buyer_email, q.buyer_name, Number(q.amount_minor)], ["", "", 1200]);
});
