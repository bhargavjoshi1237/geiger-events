import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openDoor } from "./door_harness.js";
import { exitRefusal, places, refusal, zonePlaces } from "./door_rules.js";
import { blockedMessage, ticketRefused } from "./scan.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openDoor();
});
after(async () => {
  await h?.db.close();
});

const GATES = [{ id: "g1", name: "North" }, { id: "g2", name: "South" }];
const ZONES = [{ id: "z1", name: "Backstage" }, { id: "z2", name: "Lounge" }];
const EVERYTHING = {
  doorSales: { enabled: true }, kiosk: { enabled: true, actions: { checkin: true } }, selfCheckin: { enabled: true }, rfid: { enabled: true }, session: { enabled: true },
  multiGate: { enabled: true, gates: GATES, zones: ZONES },
};

test("only reasons about the ticket itself mark it as refused on the device", () => {
  assert.equal(ticketRefused("cancelled"), true);
  assert.equal(ticketRefused("zone_not_allowed"), false);
  assert.equal(blockedMessage("zone_not_allowed", "Ana"), "Your access code isn't for this zone");
  assert.equal(blockedMessage("transferred", "Ana"), "This code was replaced when the ticket was passed on or reissued. Ask for the new ticket: Ana");
});

test("a device shows a limited code only its own gates and zones", () => {
  const rules = { scope: { gates: ["North"], zones: ["Backstage"] } };
  assert.deepEqual(places(rules, GATES, ZONES), { gates: [GATES[0]], zones: [ZONES[0]], limited: true });
  assert.equal(places({ scope: null }, GATES, ZONES).limited, false);
  assert.equal(zonePlaces({ places: { backstage: 0 } }, "Backstage"), 0);
  assert.equal(zonePlaces({ places: { backstage: 0 } }, "Lounge"), null);
  assert.equal(zonePlaces({}, ""), null);
});

test("both switches have to be on, and only scanning starts on", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const rules = (event) => h.call("service", "door_rules", { p_event: event });
  let r = await rules(id);
  assert.deepEqual([r.scanner, r.self.on, r.door.on, r.kiosk.on, r.nfc, r.gates, r.sessions, r.checkId], [{ on: true, qr: true, manual: true }, false, false, false, false, false, false, false]);
  await h.settings(EVERYTHING);
  r = await rules(id);
  assert.deepEqual([r.self.on, r.door.on, r.kiosk.on, r.nfc], [false, false, false, false], "the event's own switches are still off");
  const live = await h.event({ metadata: { checkin: { selfCheckin: true, methods: { qr: true, manual: false } }, checkinDoorKiosk: { doorSales: true, kiosk: true, rfid: true } } });
  r = await rules(live);
  assert.deepEqual([r.self.on, r.door.on, r.kiosk.on, r.nfc, r.scanner.manual], [true, true, true, true, false]);
});

test("the server and the device refuse the same scans", sql, async () => {
  await h.settings(EVERYTHING);
  const id = await h.event({ metadata: { checkin: { methods: { qr: true, manual: false } }, checkinDoorKiosk: { kiosk: true } } });
  const rules = await h.call("service", "door_rules", { p_event: id });
  const staff = (permissions) => ({ type: "staff", permissions: { canScan: true, ...permissions } });
  const cases = [
    [staff({}), "checkin", {}, null],
    [staff({}), "checkin", { method: "manual" }, "manual_off"],
    [staff({ gates: ["g1"] }), "checkin", {}, "place_needed"],
    [staff({ gates: ["g1"] }), "checkin", { gate: "north" }, null],
    [staff({ gates: ["g1"] }), "checkin", { gate: "South" }, "gate_not_allowed"],
    [staff({ gates: ["g1"] }), "checkin", { gate: "North", zone: "Backstage" }, "zone_not_allowed"],
    [staff({ zones: ["z1"] }), "checkin", { zone: "Backstage" }, null],
    [staff({ zones: ["z1"] }), "checkin", { gate: "North" }, "gate_not_allowed"],
    [staff({ gates: ["g2"], zones: ["z1"] }), "checkin", { gate: "North", zone: "Backstage" }, "gate_not_allowed"],
    [staff({ canSell: true }), "door", { method: "door" }, "door_off"],
    [{ type: "kiosk" }, "kiosk", { method: "self" }, null],
    [{ type: "kiosk" }, "kiosk", { method: "kiosk" }, null],
  ];
  for (const [role, route, place, want] of cases) {
    const setup = await h.call("service", "door_setup", { p_event: id, p_role: role });
    const args = { method: "qr", gate: "", zone: "", ...place };
    const server = (await h.db.query("select events.door_refusal($1, $2, $3, $4, $5) as out", [JSON.stringify(rules), JSON.stringify(role), args.method, args.gate, args.zone])).rows[0].out;
    assert.equal(server, want, `server ${JSON.stringify([role, place])}`);
    assert.equal(refusal(setup, { route, ...args }), want, `device ${JSON.stringify([role, place])}`);
  }
  const setup = await h.call("service", "door_setup", { p_event: id, p_role: staff({ gates: ["g1"] }) });
  assert.equal(exitRefusal(setup, { gate: "North", method: "manual" }), null, "leaving works even when manual check-in is off");
  assert.equal(exitRefusal(setup, { gate: "South" }), "gate_not_allowed");
});

test("a role's gates only count while multi-gate is on, and abilities always do", sql, async () => {
  const id = await h.event();
  const order = await h.order({ event_id: id });
  await h.settings({ multiGate: { enabled: false, gates: GATES, zones: ZONES } });
  const seller = await h.role("staff", { canScan: false, canSell: true });
  assert.equal((await h.admit(id, seller, { order })).reason, "code_not_allowed");
  assert.equal((await h.admit(id, await h.role("issue"), { order })).ok, false);
  assert.equal((await h.admit(id, await h.role("staff", { gates: ["g1"] }), { order })).ok, true);
});

test("a zone kept for some tickets lets in only the people on them", sql, async () => {
  await h.settings(EVERYTHING);
  const id = await h.event({ metadata: { tickets: [{ id: "vip", name: "VIP" }, { id: "std", name: "Standard" }], checkinGates: { gates: [], zones: [{ id: "z1", name: "Backstage", ticketIds: ["vip"] }, { id: "z2", name: "Lounge" }] } } });
  const code = await h.role("staff");
  const enter = (args) => h.admit(id, code, { zone: "Backstage", ...args });
  const std = await h.order({ event_id: id, buyer_email: "std@example.test", metadata: { tierId: "std" } });
  const mixed = await h.order({ event_id: id, buyer_email: "mix@example.test", quantity: 4, metadata: { lines: [{ ticketId: "vip", name: "VIP", qty: 1, price: 5 }, { ticketId: "std", name: "Standard", qty: 3, price: 1 }] } });
  const old = await h.order({ event_id: id, buyer_email: "old@example.test", ticket_name: "vip", quantity: 2 });
  const bundle = await h.order({ event_id: id, buyer_email: "bun@example.test", quantity: 2, metadata: { bundle: { items: [{ ticketId: "vip", qty: 1 }, { ticketId: "std", qty: 2 }] } } });
  const refused = await enter({ order: std });
  assert.deepEqual([refused.ok, refused.reason], [false, "no_zone_access"]);
  assert.equal((await h.admit(id, code, { zone: "Lounge", order: std })).ok, true, "an open zone takes every ticket");
  assert.equal((await enter({ order: mixed })).party, 1);
  assert.equal((await enter({ order: old })).party, 2, "an order from before ticket ids goes by the ticket's name");
  assert.equal((await enter({ order: bundle })).party, 2);
  const crew = await h.guest(id, { name: "Crew" });
  const guest = await h.guest(id, { email: "Mix@example.test" });
  assert.equal((await enter({ guest: crew })).reason, "no_zone_access");
  assert.equal((await enter({ guest })).ok, false, "already inside with the order under the same email");
  const snap = await h.call(null, "checkin_snapshot", { p_event: id, p_code: code, p_device: null, p_route: "checkin", p_app_version: null, p_agent: null, p_queued: 0 });
  assert.equal(snap.event.rules.scope, null);
  assert.equal(snap.event.rules.catalog, undefined);
});

test("a device's guest list carries who may enter a kept zone", sql, async () => {
  await h.settings({ ...EVERYTHING, offline: { enabled: true } });
  const id = await h.event({ metadata: { tickets: [{ id: "vip", name: "VIP" }], checkinGates: { zones: [{ id: "z1", name: "Backstage", ticketIds: ["vip"] }] } } });
  const vip = await h.order({ event_id: id, buyer_email: "v@example.test", quantity: 3, metadata: { tierId: "vip" } });
  const std = await h.order({ event_id: id, buyer_email: "s@example.test", ticket_name: "Standard" });
  const snap = await h.call(null, "checkin_snapshot", { p_event: id, p_code: await h.role("staff"), p_device: null, p_route: "checkin", p_app_version: null, p_agent: null, p_queued: 0 });
  const of = (ticket) => snap.tickets.find((t) => t.id === ticket);
  assert.equal(zonePlaces(of(vip), "Backstage"), 3);
  assert.equal(zonePlaces(of(std), "backstage "), 0);
});

test("a ticket that was passed on is refused by its old code and works by its new one", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const old = await h.order({ event_id: id });
  const next = await h.moved(id, old);
  assert.equal((await h.admit(id, code, { order: old })).reason, "transferred");
  const [row] = (await h.db.query("select * from events.checkin_search($1, $2, $3)", [id, code, old])).rows;
  assert.deepEqual([row.status, row.admissible], ["Transferred", false]);
  assert.equal((await h.admit(id, code, { order: next })).ok, true);
});

test("a guest can't come in twice, once by their ticket and once by name", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const order = await h.order({ event_id: id, buyer_email: "two@example.test", quantity: 2 });
  const guest = await h.guest(id, { email: "Two@Example.test " });
  assert.equal((await h.admit(id, code, { order })).ok, true);
  assert.equal((await h.admit(id, code, { guest, method: "manual" })).already, true);
  const rows = (await h.db.query("select kind, checked_in from events.checkin_search($1, $2, 'two@')", [id, code])).rows;
  assert.deepEqual(rows, [{ kind: "order", checked_in: true }], "listed once");
  assert.deepEqual(await h.call(null, "checkin_stats", { p_event: id, p_code: code }), { checkedIn: 2, expected: 2 });
  await h.db.query("select events.checkin_exit($1, $2, null, $3, '', null, null, null, 'qr', null, null, null, null)", [id, code, order]);
  assert.equal((await h.call(null, "checkin_stats", { p_event: id, p_code: code })).checkedIn, 0, "people who left aren't inside");
});

test("the live board says who is expected, who came and who is inside, and needs access", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const order = await h.order({ event_id: id, buyer_email: "board@example.test", quantity: 3 });
  await h.order({ event_id: id, buyer_email: "gone@example.test", quantity: 2, status: "cancelled", cancelled_at: "2026-12-11T12:00:00Z" });
  const guest = await h.guest(id, { email: "guest@example.test" });
  await h.guest(id, { email: "waiting@example.test", status: "Waitlisted" });
  const board = async (who) => {
    const out = await h.call(who, "checkin_board", { p_project: h.PROJECT });
    return out.events?.find((e) => e.id === id) || out;
  };
  const figures = (row) => [row.expected, row.came, row.arrived, row.inside];
  assert.deepEqual(figures(await board(h.U.owner)), [4, 0, 0, 0]);
  assert.equal((await h.admit(id, code, { order, gate: "North" })).ok, true);
  assert.equal((await h.admit(id, code, { guest, gate: "South" })).ok, true);
  const full = await board(h.U.owner);
  assert.deepEqual(figures(full), [4, 4, 4, 4]);
  assert.deepEqual(full.gates, [{ name: "North", people: 3 }, { name: "South", people: 1 }]);
  await h.db.query("select events.checkin_exit($1, $2, null, $3, '', null, null, null, 'qr', null, null, null, null)", [id, code, order]);
  assert.deepEqual(figures(await board(h.U.owner)), [4, 4, 4, 1], "leaving doesn't undo having come");
  assert.equal((await board(h.U.outsider)).code, "42501");
  assert.ok((await board(null)).error);
});

test("entry and paid readers obey both tap switches, and each owed tap keeps its reader's price", sql, async () => {
  const id = await h.event({ metadata: { checkinDoorKiosk: { rfid: true } } });
  const quiet = await h.event();
  const reader = (event, key, purpose = "gate", cents = 500) =>
    h.db.query("insert into events.nfc_entry_points (project_id, event_id, name, device_key, amount_cents, currency, billing_mode, purpose) values ($1, $2, $3, $3, $4, 'eur', 'paid_every_tap', $5)", [h.PROJECT, event, key, cents, purpose]);
  const band = async (event) => {
    const order = await h.order({ event_id: event, buyer_email: "tap@example.test" });
    await h.db.query("insert into events.nfc_credentials (project_id, event_id, order_id, nfc_uid, label, attendee_key) values ($1, $2, $3, '04A201', 'Ana', $4)", [h.PROJECT, event, order, `order:${order}:0`]);
  };
  await Promise.all([reader(id, "gate-1"), reader(id, "bar-1", "payment", 250), reader(id, "info-1", "info", 0), reader(quiet, "gate-2"), band(id), band(quiet)]);
  const tap = (key, uid = "04a201") => h.call("service", "nfc_tap", { p_device_key: key, p_nfc_uid: uid });
  await h.settings({});
  assert.equal((await tap("gate-1")).reason, "POINT_INACTIVE");
  assert.equal((await tap("bar-1")).reason, "POINT_INACTIVE");
  assert.equal((await tap("info-1")).ok, true, "badge readers have their own settings");
  await h.settings(EVERYTHING);
  assert.equal((await tap("gate-2")).reason, "POINT_INACTIVE", "this event's own switch is off");
  assert.equal((await tap("gate-1", "04FFFF")).reason, "UNKNOWN_UID");
  const gate = await tap("gate-1");
  assert.deepEqual([gate.ok, gate.status, gate.amount_cents, gate.currency], [true, "pending", 500, "eur"]);
  assert.equal((await tap("bar-1")).amount_cents, 250);
  await h.db.query("update events.nfc_entry_points set amount_cents = 900 where device_key = 'gate-1'");
  const owed = await h.one("select sum(amount_cents)::integer as cents, count(*)::integer as taps from events.nfc_taps where event_id = $1 and status = 'pending'", [id]);
  assert.deepEqual(owed, { cents: 750, taps: 2 });
});

test("a single-entry wristband doesn't let its guest back in after they left", sql, async () => {
  await h.settings(EVERYTHING);
  const id = await h.event({ metadata: { checkinDoorKiosk: { rfid: true } } });
  const code = await h.role("staff");
  const order = await h.order({ event_id: id, buyer_email: "pair@example.test", quantity: 2 });
  await h.db.query("insert into events.nfc_entry_points (project_id, event_id, name, device_key, amount_cents, billing_mode, purpose) values ($1, $2, 'door', 'once-1', 0, 'free', 'gate')", [h.PROJECT, id]);
  for (const [n, uid] of ["04B001", "04B002"].entries())
    await h.db.query("insert into events.nfc_credentials (project_id, event_id, order_id, nfc_uid, label, attendee_key) values ($1, $2, $3, $4, $4, $5)", [h.PROJECT, id, order, uid, `order:${order}:${n}`]);
  await h.db.query("insert into events.nfc_credentials (project_id, event_id, nfc_uid, label, attendee_key) values ($1, $2, '04C001', 'Crew', 'crew:1')", [h.PROJECT, id]);
  const tap = (uid) => h.call("service", "nfc_tap", { p_device_key: "once-1", p_nfc_uid: uid });
  const leave = () => h.db.query("select events.checkin_exit($1, $2, null, $3, '', null, null, null, 'qr', null, null, null, null)", [id, code, order]);
  assert.equal((await tap("04B001")).ok, true);
  await leave();
  assert.deepEqual([(await tap("04B001")).reason, (await tap("04B001")).reason], ["NO_REENTRY", "NO_REENTRY"]);
  assert.equal((await tap("04B002")).ok, true, "the other guest on the order hasn't been in yet");
  assert.equal((await tap("04C001")).ok, true, "crew have no ticket to use up");
  await h.settings({ ...EVERYTHING, checkinApp: { reentry: "multi" } });
  assert.equal((await tap("04B001")).ok, true, "the project allows re-entry");
  await h.db.query("insert into events.checkin_capacity (project_id, event_id, zone_key, reentry) values ($1, $2, '', 'once')", [h.PROJECT, id]);
  await leave();
  const refused = (await Promise.all([tap("04B001"), tap("04B002")])).filter((r) => r.reason === "NO_REENTRY");
  assert.equal(refused.length, 1, "the venue's own rule wins, for the guest who left");
});

test("name lookup pages, filters and needs access to the event", sql, async () => {
  await h.settings({});
  const id = await h.event();
  for (let i = 0; i < 5; i += 1) await h.order({ event_id: id, buyer_name: `Buyer ${i}`, buyer_email: `b${i}@example.test` });
  await h.guest(id, { name: "Zed", status: "Waitlisted" });
  const look = (who, args = {}) => h.call(who, "checkin_lookup", { p_event: id, ...args });
  const first = await look(h.U.owner, { p_limit: 2 });
  assert.deepEqual([first.total, first.rows.map((r) => r.name)], [6, ["Buyer 0", "Buyer 1"]]);
  assert.deepEqual((await look(h.U.owner, { p_limit: 2, p_offset: 4 })).rows.map((r) => r.name), ["Buyer 4", "Zed"]);
  assert.equal((await look(h.U.owner, { p_status: "Waitlisted" })).total, 1);
  assert.equal((await look(h.U.owner, { p_query: "b3@" })).rows[0].name, "Buyer 3");
  assert.equal((await look(h.U.outsider)).code, "42501");
  assert.ok((await look(null)).error);
});
