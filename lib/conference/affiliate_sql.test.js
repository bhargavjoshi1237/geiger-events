import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openHarness();
});
after(async () => {
  await h?.db.close();
});

const add = async (table, fields) => {
  const keys = Object.keys(fields);
  const marks = keys.map((_, i) => `$${i + 1}`);
  const row = await h.one(`insert into events.${table} (${keys.join(",")}) values (${marks.join(",")}) returning id`, Object.values(fields));
  return row.id;
};

// A program with a 10% tier, a 20% tier from the second sale, and one affiliate on the first.
async function program(slug) {
  const event = await h.event({ metadata: { tickets: [{ id: "std", name: "Standard", price: 50 }] } });
  const id = await add("affiliate_programs", { project_id: h.PROJECT, event_id: event, status: "active", attribution_window_days: 14, auto_tiers: true });
  const first = await add("affiliate_tiers", { program_id: id, name: "Start", rank: 0, rate_model: "percent", rate_value: 10 });
  await add("affiliate_tiers", { program_id: id, name: "Plus", rank: 1, threshold_sales: 2, rate_model: "percent", rate_value: 20 });
  const affiliate = await add("affiliates", { project_id: h.PROJECT, name: slug, email: `${slug}@example.test`, slug, status: "active" });
  const enrolment = await add("affiliate_enrolments", { program_id: id, affiliate_id: affiliate, tier_id: first, ref_slug: slug });
  const sell = async (n) => {
    const order = await h.order({ event_id: event, buyer_email: `buyer${n}@example.test`, ticket_price: 50, total: 50, metadata: { tierId: "std" } });
    await h.call("service", "record_affiliate_sale", { p_order_id: order, p_ref: slug });
    return order;
  };
  const earned = (order) => h.one("select state, amount::float as amount, owed_back::float as owed from events.affiliate_commissions where order_id = $1", [order]);
  return { event, affiliate, enrolment, sell, earned };
}

const refund = (order, amount, status) => h.db.query("update events.event_orders set refunded_total = $2, status = $3 where id = $1", [order, amount, status]);

test("a sale through a link earns once, and a refund takes the commission back", sql, async () => {
  const p = await program("anna");
  const order = await p.sell(1);
  await h.call("service", "record_affiliate_sale", { p_order_id: order, p_ref: "anna" });
  assert.deepEqual(await p.earned(order), { state: "pending", amount: 5, owed: 0 });
  await refund(order, 25, "confirmed");
  assert.equal((await p.earned(order)).amount, 2.5, "half refunded, half kept");
  await refund(order, 50, "refunded");
  assert.equal((await p.earned(order)).state, "reversed");
  const paid = await p.sell(2);
  await h.db.query("update events.affiliate_commissions set state = 'paid' where order_id = $1", [paid]);
  await refund(paid, 50, "refunded");
  assert.equal((await p.earned(paid)).owed, 5, "money already paid out is owed back");
});

test("a paused affiliate earns nothing, and a link is remembered for as long as the program says", sql, async () => {
  const p = await program("bea");
  const click = () => h.call("service", "record_affiliate_click", { p_event: p.event, p_ref: "bea", p_visitor: "v1" });
  assert.deepEqual(await click(), { ok: true, window_days: 14 });
  await h.db.query("update events.affiliates set status = 'suspended' where id = $1", [p.affiliate]);
  assert.equal((await click()).ok, false);
  assert.equal(await p.earned(await p.sell(1)), undefined);
  await h.db.query("update events.affiliates set status = 'active' where id = $1", [p.affiliate]);
  await h.db.query("update events.affiliate_enrolments set status = 'paused' where id = $1", [p.enrolment]);
  assert.equal(await p.earned(await p.sell(2)), undefined, "paused in this program only");
});

test("an affiliate moves up when their sales reach the next tier", sql, async () => {
  const p = await program("cleo");
  assert.equal((await p.earned(await p.sell(1))).amount, 5);
  await p.sell(2);
  assert.equal((await p.earned(await p.sell(3))).amount, 10, "the third sale is paid at the new rate");
  const moves = await h.one("select count(*)::integer as n from events.affiliate_tier_changes where enrolment_id = $1", [p.enrolment]);
  assert.equal(moves.n, 1);
});
