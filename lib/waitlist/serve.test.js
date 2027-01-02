import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const forward = (names, at) => js(names.map((n) => `export const ${n}=(...a)=>globalThis.__list.${at}.${n}(...a);`).join(""));
const mocks = {
  "@/lib/waitlist/store": forward(["findByRegistration", "findEntry", "openEntries", "updateEntry", "offerPlace", "endOffer", "bookEntry", "unbookEntry", "leaveLine", "dueEvents", "heldThrough", "someoneIsFirst"], "store"),
  "@/lib/waitlist/emails": js("export const tellGuest=async(kind,e)=>{globalThis.__list.mail.push([kind,e.id]);};"),
  "@/lib/checkout/payments": js("export const loadPayment=async(...a)=>globalThis.__list.load(...a);"),
  "@/lib/checkout/complete": js(`export const completeOrder=async(p,{place})=>{
    const s=p.settle?await p.settle(place):null;
    if(s&&s.state!=="charged")return{ok:false,state:s.state,error:"not charged"};
    const r=s?s.booking:await place.book();
    if(r.ok)globalThis.__list.tickets.push(r.orderId);
    return r.ok?{ok:true,orderId:r.orderId}:{ok:false,paid:true,soldOut:r.soldOut};};`),
  "@/lib/registrations/waitlist_job": js("export const runWaitlist=(o)=>globalThis.__list.guests(o);"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({});"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>structuredClone(globalThis.__list.event);"),
  "@/lib/events/page_access/blocked": js("export const anyBlocked=async(_p,emails)=>emails.some((e)=>globalThis.__list.blocked?.includes(e));"),
  "@/lib/events/checkout_pricing": js("export const priceCheckout=(e,{ticketId,quantity})=>{const t=e.tickets.find(t=>t.id===ticketId);return{ok:true,price:t.price,unitPrice:t.price,ticketSubtotal:t.price*quantity,qty:quantity,ticketName:t.name};};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { eventAfterWaitlist, leaveWaitlist, promoteGuest, releaseHold, releaseHoldsThrough, runDue, serveWaitlist, settleWaitlistPayment, tidyWaitlist } = await import("./serve.js");

const soon = (minutes = 60) => new Date(Date.now() + minutes * 60_000).toISOString();
const ago = (minutes) => soon(-minutes);

// An event with `free` places, a line of guests, and one card hold per payment id.
let list;
const cards = {};
const guest = (id, over = {}) => ({
  id, event_id: "e1", registration_id: `r-${id}`, ticket_id: "a", ticket_name: "Adult", quantity: 1, state: "waiting", place: list.entries.length + 1,
  name: id, email: `${id}@x.test`, here: true, price: 20, unit_price: 20, pay_channel: null, pay_ref: null, hold_until: null, order_id: null, invited_at: "yes", ...over,
});
const add = (id, over) => (list.entries.push(guest(id, over)), id);
const hold = (id, over = {}) => {
  cards[`cs-${id}`] = { status: "held", failed: [], declines: false };
  return add(id, { state: "held", pay_channel: "acct_1", pay_ref: `cs-${id}`, hold_until: soon(), ...over });
};
const find = (id) => list.entries.find((e) => e.id === id);
const states = () => Object.fromEntries(list.entries.map((e) => [e.id, e.state]));
const free = (n) => { list.event.sold = 100 - n; };

beforeEach(() => {
  for (const key of Object.keys(cards)) delete cards[key];
  const take = (qty) => {
    if (100 - list.event.sold < qty) return false;
    list.event.sold += qty;
    return true;
  };
  list = globalThis.__list = {
    event: {
      id: "e1", projectId: "p1", name: "Gala", status: "On sale", capacity: 100, sold: 100, date: "2099-01-01",
      tickets: [{ id: "a", name: "Adult", price: 20, qty: 0 }], waitlistRules: { cardHolds: true, holdFirst: 10 },
    },
    entries: [], mail: [], tickets: [], guests: async () => ({ expired: 0, offered: 0, confirmed: 0, emailed: 0 }),
    store: {
      findByRegistration: async (id) => structuredClone(list.entries.find((e) => e.registration_id === id) || null),
      findEntry: async (id) => structuredClone(find(id) || null),
      openEntries: async () => structuredClone(list.entries.filter((e) => ["waiting", "held", "taking", "offered"].includes(e.state)).sort((a, b) => a.place - b.place)),
      updateEntry: async (id, patch, from) => {
        const e = find(id);
        if (from && e.state !== from) return null;
        return structuredClone(Object.assign(e, patch));
      },
      offerPlace: async (id, until) => {
        const e = find(id);
        if (!["waiting", "lapsed"].includes(e.state) || !take(e.quantity)) return false;
        Object.assign(e, { state: "offered", offer_until: until.toISOString() });
        return true;
      },
      endOffer: async (id, state = "lapsed") => {
        const e = find(id);
        if (e.state !== "offered") return false;
        list.event.sold -= e.quantity;
        e.state = state;
        return true;
      },
      bookEntry: async (id, { key, quote }) => {
        const e = find(id);
        list.quote = quote;
        if (e.order_id) return { ok: true, orderId: e.order_id, created: false };
        if (!e.here || e.state === "left") return { ok: false, gone: true };
        if (e.state === "offered") list.event.sold -= e.quantity;
        if (!take(e.quantity)) return { ok: false, full: true };
        Object.assign(e, { order_id: `o-${id}`, orderKey: key, state: e.state === "taking" ? "taking" : "booked" });
        return { ok: true, orderId: e.order_id, created: true };
      },
      unbookEntry: async (id, key, note) => {
        const e = find(id);
        if (e.order_id) list.event.sold -= e.quantity;
        Object.assign(e, { state: "waiting", order_id: null, pay_ref: null, pay_channel: null, hold_until: null, note });
      },
      leaveLine: async (id) => void Object.assign(find(id), { state: "left", here: false }),
      dueEvents: async () => ["e1"],
      someoneIsFirst: async () => list.entries.some((e) => e.state === "held"),
    },
    load: async (channel, id) => {
      const card = cards[id];
      if (!card || card.status === "gone") return { problem: { ok: false, paid: false } };
      return {
        payment: {
          key: id, intent: `pi-${id}`, buyer: {}, meta: card.meta || {},
          hold: async () => ({ status: card.status, failed: card.failed, heldUntil: null }),
          release: async () => {
            if (card.releaseFails) throw new Error("Stripe is down");
            if (card.status === "charged") return false;
            card.status = "released";
            return true;
          },
          settle: card.status === "charged" ? null : async ({ book, unbook }) => {
            if (card.status === "released") return await unbook(), { state: "released" };
            const booking = await book();
            if (!booking.ok) {
              if (!booking.soldOut) return { state: "unbooked", booking };
              card.status = "released";
              await unbook();
              return { state: "released", reason: "sold_out" };
            }
            if (card.outage) throw new Error("Stripe is down");
            if (card.declines) {
              card.status = "released";
              await unbook();
              return { state: "released", reason: "charge_failed" };
            }
            card.status = "charged";
            return { state: "charged", first: true, booking };
          },
        },
      };
    },
  };
});

test("a freed place goes to the first held card, which is charged; people without one are passed over", async () => {
  add("ann"); hold("bob"); hold("cat"); free(1);
  await serveWaitlist("e1");
  assert.deepEqual(states(), { ann: "waiting", bob: "booked", cat: "held" });
  assert.deepEqual([cards["cs-bob"].status, cards["cs-cat"].status, list.tickets], ["charged", "held", ["o-bob"]]);
});

test("a card that can't be charged passes the place on, and that guest is told and keeps their spot", async () => {
  hold("ann"); hold("bob"); free(1);
  cards["cs-ann"].declines = true;
  await serveWaitlist("e1");
  assert.deepEqual(states(), { ann: "waiting", bob: "booked" });
  assert.deepEqual(list.mail, [["charge_failed", "ann"]]);
  assert.equal(list.event.sold, 100);
});

test("a guest who needs two places is skipped while only one is free", async () => {
  hold("ann", { quantity: 2 }); hold("bob"); free(1);
  await serveWaitlist("e1");
  assert.deepEqual(states(), { ann: "held", bob: "booked" });
});

test("losing the place to someone else at the last moment keeps the hold", async () => {
  hold("ann"); free(1);
  const book = list.store.bookEntry;
  list.store.bookEntry = async (...a) => ((list.event.sold = 100), book(...a));
  await serveWaitlist("e1");
  assert.deepEqual([states(), cards["cs-ann"].status, list.mail], [{ ann: "held" }, "held", []]);
});

test("two runs at once charge a card once", async () => {
  hold("ann"); free(2);
  await Promise.all([serveWaitlist("e1"), serveWaitlist("e1")]);
  assert.deepEqual([states(), list.tickets, list.event.sold], [{ ann: "booked" }, ["o-ann"], 99]);
});

test("nothing is sold while the organiser has closed sales by hand", async () => {
  hold("ann"); free(5);
  list.event.status = "Sold out";
  await serveWaitlist("e1");
  assert.deepEqual(states(), { ann: "held" });
});

test("auto-promote offers what's left to people without a card, held cards first", async () => {
  add("ann"); hold("bob"); add("cat"); free(2);
  list.event.waitlistRules.autoPromote = true;
  await serveWaitlist("e1");
  assert.deepEqual(states(), { ann: "offered", bob: "booked", cat: "waiting" });
  assert.deepEqual(list.mail, [["offered", "ann"]]);
});

test("a free ticket is booked straight away", async () => {
  add("ann"); free(1);
  list.event.tickets[0].price = 0;
  list.event.waitlistRules = { autoPromote: true };
  await serveWaitlist("e1");
  assert.deepEqual([states(), list.tickets], [{ ann: "booked" }, ["o-ann"]]);
});

test("a hold whose time is up is let go, and the guest stays in line", async () => {
  hold("ann", { hold_until: ago(1) });
  await tidyWaitlist("e1");
  assert.deepEqual([states(), cards["cs-ann"].status, list.mail], [{ ann: "waiting" }, "released", [["hold_ended", "ann"]]]);
});

test("turning card holds off, or taking a guest off the list, lets the hold go", async () => {
  hold("ann"); hold("bob", { here: false });
  list.event.waitlistRules.cardHolds = false;
  await tidyWaitlist("e1");
  assert.deepEqual([cards["cs-ann"].status, cards["cs-bob"].status], ["released", "released"]);
  assert.deepEqual([states().ann, states().bob], ["waiting", "left"]);
});

test("a charge that stopped halfway is finished later, without a second booking", async () => {
  hold("ann"); free(1);
  cards["cs-ann"].outage = true;
  await serveWaitlist("e1");
  assert.deepEqual([states().ann, list.event.sold], ["taking", 100]);
  await tidyWaitlist("e1");
  assert.equal(states().ann, "taking", "too soon to step in");
  cards["cs-ann"].outage = false;
  find("ann").updated_at = ago(6);
  await tidyWaitlist("e1");
  assert.deepEqual([states().ann, cards["cs-ann"].status, list.tickets], ["booked", "charged", ["o-ann"]]);
});

test("a release that failed is tried again and never turns into a charge", async () => {
  hold("ann");
  cards["cs-ann"].releaseFails = true;
  await assert.rejects(releaseHold(await list.store.findEntry("ann")));
  assert.equal(states().ann, "taking");
  cards["cs-ann"].releaseFails = false;
  find("ann").updated_at = ago(6);
  free(5);
  list.event.status = "Sold out";
  await tidyWaitlist("e1");
  assert.deepEqual([states().ann, cards["cs-ann"].status], ["waiting", "released"]);
});

test("a hold that was charged after all isn't thrown away", async () => {
  hold("ann"); free(1);
  cards["cs-ann"].status = "charged";
  await releaseHold(await list.store.findEntry("ann"));
  assert.deepEqual([states().ann, list.tickets], ["booked", ["o-ann"]]);
});

test("an offer nobody took goes to the next in line", async () => {
  add("ann"); add("bob"); free(1);
  list.event.waitlistRules = { autoPromote: true };
  await serveWaitlist("e1");
  find("ann").offer_until = ago(1);
  await runDue();
  assert.deepEqual(states(), { ann: "lapsed", bob: "offered" });
  assert.deepEqual(list.mail, [["offered", "ann"], ["offer_ended", "ann"], ["offered", "bob"]]);
});

test("the timer serves the guests without an entry after the line", async () => {
  add("ann"); free(1);
  list.event.waitlistRules = { autoPromote: true };
  const now = new Date();
  const request = new Request("https://x.test/");
  let asked;
  list.guests = async (options) => {
    asked = { ...options, ann: states().ann };
    return { expired: 1, offered: 2, confirmed: 0, emailed: 2 };
  };
  const result = await runDue({ now, budgetMs: 20_000, request });
  assert.deepEqual([asked.now, asked.request, asked.ann], [now, request, "offered"]);
  assert.ok(asked.budgetMs > 15_000 && asked.budgetMs <= 20_000);
  assert.deepEqual(result, { ok: true, due: 1, done: 1, guests: { expired: 1, offered: 2, confirmed: 0, emailed: 2 } });
});

test("when one half of the timer's work fails, the other still runs and the failure is reported", async (t) => {
  t.mock.method(console, "error", () => {});
  add("ann"); free(1);
  list.event.waitlistRules = { autoPromote: true };
  for (const guests of [async () => { throw new Error("no such function"); }, async () => ({ ok: false, error: "no such function" })]) {
    list.guests = guests;
    const result = await runDue();
    assert.deepEqual([states().ann, result.ok, result.done, result.error], ["offered", false, 1, "guests: no such function"]);
  }

  let served = false;
  list.guests = async () => { served = true; return { offered: 1 }; };
  list.store.dueEvents = async () => { throw new Error("timed out"); };
  const result = await runDue();
  assert.deepEqual([served, result.ok, result.guests, result.error], [true, false, { offered: 1 }, "line: timed out"]);
});

test("an offer that was paid at the last moment is booked, not ended", async () => {
  add("ann", { state: "offered", offer_until: ago(1), pay_channel: "acct_1", pay_ref: "cs-late" });
  cards["cs-late"] = { status: "charged", failed: [] };
  await tidyWaitlist("e1");
  assert.deepEqual([states().ann, list.tickets, list.event.sold], ["booked", ["o-ann"], 100]);
});

test("leaving the list lets the card go first", async () => {
  hold("ann"); add("bob", { state: "offered" });
  await leaveWaitlist(await list.store.findEntry("ann"));
  await leaveWaitlist(await list.store.findEntry("bob"));
  assert.deepEqual([states(), cards["cs-ann"].status, list.event.sold], [{ ann: "left", bob: "left" }, "released", 99]);
});

test("the organiser can promote anyone by hand, even with sales closed", async () => {
  add("ann"); hold("bob"); free(2);
  list.event.status = "Sold out";
  assert.equal(await promoteGuest("r-bob"), "booked");
  assert.equal(await promoteGuest("r-ann"), "offered");
  assert.equal(await promoteGuest("r-ann"), "offered", "asking twice offers one place");
  assert.equal(await promoteGuest("r-bob"), "gone");
  add("cat");
  assert.equal(await promoteGuest("r-cat"), "full");
  assert.equal(await promoteGuest("r-nobody"), "none", "someone added by hand has no ticket to offer");
});

test("someone the organiser blocked, or whose ticket's sales are over, doesn't hold up the line", async () => {
  hold("ann"); hold("bob"); free(1);
  list.blocked = ["ann@x.test"];
  await serveWaitlist("e1");
  assert.deepEqual([states(), cards["cs-ann"].status], [{ ann: "held", bob: "booked" }, "held"]);
  free(1);
  list.blocked = [];
  list.event.tickets[0].rules = { sales: { mode: "window", endAt: "2020-01-01" } };
  await serveWaitlist("e1");
  assert.equal(states().ann, "held");
});

test("people who move into the range are told once", async () => {
  add("ann", { invited_at: null }); add("bob", { invited_at: null });
  list.event.waitlistRules.holdFirst = 1;
  await tidyWaitlist("e1");
  await tidyWaitlist("e1");
  assert.deepEqual(list.mail, [["may_hold", "ann"]]);
});

// What a guest's own payment does.
const paid = async (id, meta, over = {}) => {
  cards[id] = { status: "held", failed: [], meta: { eventId: "e1", price: "20", unitPrice: "20", quantity: "1", currency: "usd", ...meta }, ...over };
  const { payment } = await list.load("acct_1", id);
  return settleWaitlistPayment(payment, { name: "acct_1" });
};

test("a new hold is kept with when it ends, and used at once if a place is free", async () => {
  add("ann"); add("bob");
  const kept = await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold" });
  assert.deepEqual([kept.ok, kept.waitlist, states().ann, find("ann").amount], [true, "held", "held", 20]);
  assert.ok(new Date(find("ann").hold_until) > new Date());
  free(1);
  const lucky = await paid("cs-2", { waitlistEntry: "bob", waitlistKind: "hold" });
  assert.equal(lucky.waitlist, "held", "ann was first");
  assert.deepEqual(states(), { ann: "booked", bob: "held" });
});

test("a hold is booked at exactly what the guest agreed to, tax included, even after the price went up", async () => {
  add("ann");
  const stored = { currency: "usd", total: 2200, donation: 0, tax: { inclusive: false, lines: [{ name: "VAT", percent: 10, amount: 200 }] }, unit: 20, record: { tax: { amount: 2 } } };
  await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold", quote: JSON.stringify(stored) });
  assert.equal(find("ann").amount, 22);
  list.event.tickets[0].price = 35;
  free(1);
  await serveWaitlist("e1");
  assert.deepEqual([states().ann, list.quote.total, list.quote.record.tax.amount], ["booked", 22, 2]);
});

test("a card that breaks a rule is let go and not kept", async () => {
  add("ann");
  const result = await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold" }, { failed: ["cvc"] });
  assert.deepEqual([result.ok, result.refused, states().ann, cards["cs-1"].status], [false, true, "waiting", "released"]);
});

test("a second hold for the same guest is let go", async () => {
  add("ann");
  await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold" });
  const again = await paid("cs-2", { waitlistEntry: "ann", waitlistKind: "hold" });
  assert.deepEqual([again.waitlist, cards["cs-1"].status, cards["cs-2"].status], ["held", "held", "released"]);
  await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold" });
  assert.equal(cards["cs-1"].status, "held", "hearing about the first one again changes nothing");
});

test("a payment that names another event's guest is let go", async () => {
  add("ann");
  const result = await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "hold", eventId: "e2" });
  assert.deepEqual([result.ok, cards["cs-1"].status, states().ann], [false, "released", "waiting"]);
});

test("paying for an offered place books it", async () => {
  add("ann", { state: "offered", offer_until: soon() });
  const result = await paid("cs-1", { waitlistEntry: "ann", waitlistKind: "offer" });
  assert.deepEqual([result.ok, result.waitlist, states().ann, list.event.sold], [true, "booked", "booked", 100]);
});

test("a sale lets the people with held cards go first, and then sees what's left", async () => {
  hold("ada");
  free(1);
  const event = structuredClone(list.event);
  const after = await eventAfterWaitlist(event);
  assert.equal(find("ada").state, "booked");
  assert.equal(after.sold, 100, "the last place went to the guest who was waiting");
});

test("a sale isn't held up when nobody is first, or when the waiting list can't be read", async (t) => {
  add("ada");
  free(1);
  const event = structuredClone(list.event);
  assert.equal(await eventAfterWaitlist(event), event);
  assert.equal(find("ada").state, "waiting");
  t.mock.method(console, "error", () => {});
  list.store.someoneIsFirst = async () => { throw new Error("no connection"); };
  assert.equal(await eventAfterWaitlist(event), event);
});

test("a hold the provider dropped itself is told as that, not as a refused card", async () => {
  hold("ann"); free(1);
  const load = list.load;
  list.load = async (...a) => {
    const { payment } = await load(...a);
    return { payment: { ...payment, ended: true } };
  };
  await serveWaitlist("e1");
  assert.deepEqual([states(), list.mail, list.tickets], [{ ann: "waiting" }, [["hold_ended", "ann"]], []]);
});

test("a payment from an older tab is let go once the place was opened again elsewhere", async () => {
  add("ann", { state: "offered", offer_until: soon(), pay_channel: "acct_1", pay_ref: "cs-new" });
  const pay = async (id, meta = {}) => {
    cards[id] = { status: "held", failed: [], declines: false };
    const { payment } = await list.load("paypal", id);
    return settleWaitlistPayment({ ...payment, meta: { waitlistEntry: "ann", waitlistKind: "offer", eventId: "e1", ...meta } }, { name: "paypal" });
  };
  const old = await pay("pp-old", { beside: "acct_1:cs-old" });
  assert.deepEqual([old.ok, old.paid, cards["pp-old"].status, find("ann").state], [false, false, "released", "offered"]);
  assert.equal((await pay("pp-new", { beside: "acct_1:cs-new" })).ok, true);
  assert.deepEqual([cards["pp-new"].status, find("ann").state], ["charged", "booked"]);
});

test("disconnecting an account lets the cards held through it go first", async () => {
  hold("ann", { pay_channel: "square" }); hold("bob");
  list.store.heldThrough = async (organizationId, channel) => (assert.equal(organizationId, "org1"), list.entries.filter((e) => e.state === "held" && e.pay_channel === channel));
  await releaseHoldsThrough("org1", "square");
  assert.deepEqual(states(), { ann: "waiting", bob: "held" });
  assert.deepEqual([cards["cs-ann"].status, list.mail], ["released", [["hold_ended", "ann"]]]);
});
