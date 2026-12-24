import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("./") && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { bindingFor, checkBadgeFile } = await import("./badge_file.js");
const { billTotal, summarizeBills } = await import("./tap_bills.js");

const order = (id, code, email, seat) => ({ key: `order:${id}:${seat}`, id, source: "order", name: "Ana Reis", email, code });
const PEOPLE = [
  order("o1", "AAAA1111", "ana@example.test", 0),
  order("o1", "AAAA1111", "ana@example.test", 1),
  { key: "reg:r1", id: "r1", source: "registration", name: "Bo Lund", email: "bo@example.test", code: "BBBB2222" },
  { key: "reg:r2", id: "r2", source: "registration", name: "Bo Lund", email: "bo.l@example.test", code: "CCCC3333" },
  { key: "speaker:s1", id: "s1", source: "speaker", name: "Speaker", email: "s@example.test", code: "DDDD4444" },
];
const check = (lines, bound = []) => checkBadgeFile(["nfc_uid,ticket_code,email,name", ...lines].join("\n"), PEOPLE, bound);
const reasons = (result) => result.problems.map((p) => [p.line, p.reason]);

test("a ticket for two takes two wristbands and refuses a third", () => {
  const result = check(["04:A2:01,AAAA1111,,", "04A202,aaaa1111,ana@example.test,", "04A203,AAAA1111,,"]);
  assert.deepEqual(result.ready.map((r) => [r.uid, r.person.key]), [["04A201", "order:o1:0"], ["04A202", "order:o1:1"]]);
  assert.deepEqual(reasons(result), [[4, "This ticket is for 2 people and already has 2 wristbands in this file"]]);
  assert.deepEqual(bindingFor(result.ready[1].person), { registrationId: null, orderId: "o1", attendeeKey: "order:o1:1", label: "Ana Reis" });
});

test("a chip goes to the member of the party the line names, even when others have none yet", () => {
  const party = ["Ada", "Cai", "Zoe"].map((name, i) => ({ key: `reg:r9:${i}`, id: "r9", source: "registration", name, email: "ada@example.test", code: "EEEE5555" }));
  const text = ["nfc_uid,ticket_code,name,email", ",EEEE5555,Ada,ada@example.test", "04A208,EEEE5555,Zoe,ada@example.test", "04A209,EEEE5555,,"].join("\n");
  const result = checkBadgeFile(text, party, []);
  assert.deepEqual(result.ready.map((r) => [r.uid, r.person.name]), [["04A208", "Zoe"], ["04A209", "Ada"]]);
  assert.equal(result.blank, 1);
});

test("a wrong line is named instead of being bound to someone else", () => {
  const result = check(["04A201,ZZZZ9999,,Bo Lund", "04A202,BBBB2222,ana@example.test,", "04A203,,,Bo Lund", "04A204,,nobody@example.test,", ",BBBB2222,,", "04A205,BBBB2222,,", "04-A2-05,CCCC3333,,", "04A206,DDDD4444,,", "04A207,,,"]);
  assert.deepEqual(result.ready.map((r) => r.person.key), ["reg:r1"]);
  assert.equal(result.blank, 1);
  assert.deepEqual(reasons(result), [
    [2, "No guest has the ticket code ZZZZ9999"],
    [3, "The email isn't the one on this ticket"],
    [4, "More than one guest fits. Add their ticket code"],
    [5, "No guest has the email nobody@example.test"],
    [8, "The same chip is on line 7"],
    [9, "No guest has the ticket code DDDD4444"],
    [10, "No ticket code, email or name on this line"],
  ]);
});

test("what is already bound is left alone, and a moved wristband says whose it was", () => {
  const bound = [
    { nfcUid: "04A201", registrationId: "r1", orderId: null, label: "Bo Lund", active: true },
    { nfcUid: "EVT_7", registrationId: "r1", orderId: null, label: "Bo Lund", active: true },
    { nfcUid: "04A203", registrationId: "r2", orderId: null, label: "Bo Lund", active: false },
  ];
  const result = check(["04a201,BBBB2222,,", "evt-7,AAAA1111,,", "04A203,CCCC3333,,"], bound);
  assert.equal(result.same, 1);
  assert.deepEqual(result.ready.map((r) => [r.uid, r.person.id, r.movedFrom]), [["EVT_7", "o1", "Bo Lund"], ["04A203", "r2", ""]]);
});

test("a file without chip IDs or lines says so", () => {
  assert.match(checkBadgeFile("", PEOPLE, []).error, /no lines/);
  assert.match(checkBadgeFile("ticket_code,rfid_id\nAAAA1111,\n", PEOPLE, []).error, /no chip IDs/);
});

test("one guest's taps in two currencies are two bills", () => {
  const tap = (currency, amountCents, status = "pending") => ({ id: currency, registrationId: "r1", nfcUid: "04A201", attendeeName: "Bo", currency, amountCents, status });
  const bills = summarizeBills([tap("usd", 500), tap("usd", 250), tap("eur", 300), tap("usd", 900, "settled"), tap("eur", 100, "void")]);
  const text = (cents, currency) => `${currency} ${cents}`;
  assert.deepEqual(bills.map((b) => [b.currency, b.pendingCents, b.settledCents, b.taps]), [["usd", 750, 900, 3], ["eur", 300, 0, 2]]);
  assert.equal(billTotal(bills, "pendingCents", text), "usd 750 + eur 300");
  assert.equal(billTotal(bills, "settledCents", text), "usd 900");
  assert.equal(billTotal([], "pendingCents", text, "gbp"), "gbp 0");
});
