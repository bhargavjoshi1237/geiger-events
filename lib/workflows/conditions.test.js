import assert from "node:assert/strict";
import { test } from "node:test";

import { checkCondition, waitMs } from "./conditions.js";

const step = (type, config) => ({ type, config });
const facts = { tags: ["Press", "vip"], tickets: ["Early Bird"], total: 250, isMember: false, visits: 2 };

test("order amount", () => {
  assert.equal(checkCondition(step("if.order_amount", { operator: "greater than", amount: "100" }), facts).met, true);
  assert.equal(checkCondition(step("if.order_amount", { operator: "greater than", amount: "250" }), facts).met, false);
  assert.equal(checkCondition(step("if.order_amount", { operator: "equal to", amount: "250.00" }), facts).met, true);
  assert.equal(checkCondition(step("if.order_amount", { operator: "less than", amount: "300" }), facts).met, true);
  assert.match(checkCondition(step("if.order_amount", { operator: "less than", amount: "100" }), facts).why, /250\.00.*less than 100/);
});

test("a free order counts as zero, no order at all never passes", () => {
  assert.equal(checkCondition(step("if.order_amount", { operator: "less than", amount: "1" }), { total: 0 }).met, true);
  assert.equal(checkCondition(step("if.order_amount", { operator: "less than", amount: "1" }), { total: null }).met, false);
  assert.equal(checkCondition(step("if.order_amount", { operator: "greater than", amount: "" }), facts).met, false);
});

test("ticket type matches part of the name in any case", () => {
  assert.equal(checkCondition(step("if.ticket_type", { ticketType: "early" }), facts).met, true);
  assert.equal(checkCondition(step("if.ticket_type", { ticketType: "Balcony" }), facts).met, false);
  assert.equal(checkCondition(step("if.ticket_type", { ticketType: " " }), facts).met, false);
});

test("tags match whole names in any case", () => {
  assert.equal(checkCondition(step("if.has_tag", { tag: "PRESS " }), facts).met, true);
  assert.equal(checkCondition(step("if.has_tag", { tag: "Pre" }), facts).met, false);
  assert.equal(checkCondition(step("if.has_tag", { tag: "" }), facts).met, false);
});

test("buyer attributes", () => {
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is VIP" }), facts).met, true);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is VIP" }), { tickets: ["VIP table"] }).met, true);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is VIP" }), { tickets: ["Viper pit"] }).met, false);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is returning" }), facts).met, true);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is first-time" }), facts).met, false);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is member" }), facts).met, false);
});

test("anything unknown stops the workflow instead of letting it through", () => {
  assert.equal(checkCondition(step("if.moon_phase", {}), facts).met, false);
  assert.equal(checkCondition(step("if.buyer_attribute", { attribute: "Is rich" }), facts).met, false);
  assert.equal(checkCondition(undefined).met, false);
});

test("waits", () => {
  assert.equal(waitMs({ amount: "2", unit: "days" }), 2 * 86_400_000);
  assert.equal(waitMs({ amount: "1" }), 3_600_000);
  assert.equal(waitMs({ amount: "-4", unit: "days" }), 0);
  assert.equal(waitMs({ amount: "9999", unit: "days" }), 365 * 86_400_000);
});
