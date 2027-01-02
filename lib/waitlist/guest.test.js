import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const forward = (names) => js(names.map((n) => `export const ${n}=(...a)=>globalThis.__guest.${n}(...a);`).join(""));
const mocks = {
  "@/lib/waitlist/store": forward(["findByToken", "findEntry", "joinLine", "updateEntry"]),
  "@/lib/waitlist/emails": js("export const tellGuest=async(kind,e)=>{globalThis.__guest.mail.push([kind,e.id]);};"),
  "@/lib/waitlist/serve": forward(["leaveWaitlist", "releaseHold", "settleWaitlistPayment"]),
  "@/lib/checkout/payments": forward(["loadPayment"]),
  "@/lib/checkout/channel": js("export const HELD_SESSION_MS=31*60000;export const statementDescriptor=()=>'';export const checkoutChannel=()=>globalThis.__guest.checkoutChannel();"),
  "@/lib/checkout/start": forward(["startCheckout"]),
  "@/lib/events/page_access/server": forward(["bookingRefusal"]),
  "@/lib/events/sale_form": forward(["formCodeProblem"]),
  "@/lib/orders/buyer_limit": forward(["buyerLimitProblem"]),
  "@/lib/net/public_limit": js("export const callerKey=()=>'1.2.3.4';export const underLimit=async(sb,key)=>!globalThis.__guest.full?.(key);"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({});"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { joinWaitlist, waitlistAction, waitlistView } = await import("./guest.js");

const soon = (minutes = 60) => new Date(Date.now() + minutes * 60_000).toISOString();
let g, event, entry;
beforeEach(() => {
  event = {
    id: "e1", projectId: "p1", name: "Gala", status: "On sale", capacity: 10, sold: 10, date: "2099-01-01", payments: { currency: "CAD" },
    tickets: [{ id: "a", name: "Adult", price: 20, qty: 0 }], waitlistRules: { cardHolds: true, holdFirst: 2, holdDays: 3 },
  };
  entry = {
    id: "w1", event_id: "e1", access_token: "secret", ticket_id: "a", ticket_name: "Adult", quantity: 2, state: "waiting", place: 1, here: true,
    name: "Ada", email: "ada@x.test", pay_channel: null, pay_ref: null, hold_until: null, offer_until: null, pay_until: null, order_id: null, amount: null,
  };
  g = globalThis.__guest = {
    mail: [], sent: null, closed: [],
    bookingRefusal: async (...a) => ((g.asked = a.slice(1)), g.refusal || null),
    formCodeProblem: async (request, e, code) => (e.registrationForm?.code && code !== "1234" ? { error: "That registration code isn't right.", status: 403 } : null),
    buyerLimitProblem: async () => g.overLimit || "",
    findByToken: async () => entry,
    findEntry: async () => entry,
    joinLine: async (input) => ((g.joined = input), { entry, created: true }),
    updateEntry: async (id, patch, from) => (entry.state === from ? Object.assign(entry, patch) : null),
    leaveWaitlist: async () => "left",
    releaseHold: async () => ((entry.state = "waiting"), "released"),
    settleWaitlistPayment: async () => ({ ok: true, waitlist: "booked" }),
    loadPayment: async (channel, id, options) => (g.closed.push([channel, id, options.closeUnpaid]), { problem: { ok: false, paid: false } }),
    checkoutChannel: async () => ({ channel: { kind: "connected", organizationId: "o1", stripeAccount: "acct_1" } }),
    startCheckout: async (input) => ((g.sent = input), { payment: { sessionId: "cs_1", pay: "acct_1" } }),
  };
});
const act = (action) => waitlistAction(entry, event, { action, returnUrl: "https://x.test/e/e1/waitlist?t=secret", inPage: true });

test("joining gives the guest their private link and emails it", async () => {
  const result = await joinWaitlist(event, { name: " Ada ", email: " ada@x.test ", ticketId: "a", quantity: 2 });
  assert.deepEqual([result.status, result.body.token], [200, "secret"]);
  assert.deepEqual(g.joined, { eventId: "e1", ticketId: "a", ticketName: "Adult", quantity: 2, name: "Ada", email: "ada@x.test" });
  assert.deepEqual(g.mail, [["joined", "w1"]]);
});

test("someone already on the list is emailed the link, and it isn't shown to whoever typed the address", async () => {
  g.joinLine = async () => ({ entry, created: false });
  const result = await joinWaitlist(event, { name: "Eve", email: "ada@x.test", ticketId: "a", quantity: 1 });
  assert.deepEqual([result.body, g.mail], [{ ok: true, already: true }, [["link", "w1"]]]);
});

test("a wrong request is refused without touching the list", async () => {
  const result = await joinWaitlist({ ...event, sold: 5 }, { name: "Ada", email: "ada@x.test", ticketId: "a", quantity: 1 });
  assert.equal(result.status, 409);
  assert.equal(g.joined, undefined);
});

test("blocked people, the page's lock, the limit per person and the form's code hold here too", async () => {
  const join = (over) => joinWaitlist(event, { name: "Ada", email: "ada@x.test", ticketId: "a", quantity: 1, ...over });
  g.refusal = { code: "blocked", status: 403, error: "This email address can't be used to register." };
  assert.deepEqual([(await join()).status, g.asked], [403, ["e1", { email: "ada@x.test", kind: "checkout", ownLink: false }]]);
  assert.equal((await act("hold")).status, 403);
  Object.assign(entry, { state: "offered", offer_until: soon(5) });
  assert.equal((await act("claim")).status, 403);
  assert.deepEqual([g.sent, g.joined, entry.pay_until], [null, undefined, null]);
  g.refusal = { code: "waitlisted", status: 409, error: "You're already on the waitlist." };
  assert.equal((await act("claim")).status, 200, "being on the list is no reason to refuse");
  g.refusal = null;
  g.overLimit = "Each person can have up to 1 ticket for this event.";
  assert.equal((await join()).body.error, g.overLimit);
  g.overLimit = "";
  event.registrationForm = { code: "1234", needsCode: true };
  assert.equal((await join()).status, 403);
  assert.equal((await join({ formCode: "1234" })).status, 200);
});

test("holding a card costs what checkout would charge: tax, member discount and order size price", async () => {
  event.tax = { inclusive: false, rates: [{ id: "hst", name: "HST", percent: 10, tickets: true }] };
  const quote = () => JSON.parse(g.sent.metadata.quote);
  await act("hold");
  const sum = () => g.sent.items.reduce((total, i) => total + i.amount * i.quantity, 0) - (g.sent.discount?.amountOff || 0);
  assert.deepEqual([sum(), quote().total], [4400, 4400]);
  assert.equal(waitlistView(entry, event).amount, 44);
  const member = { percent: 50, planId: "m1", planName: "Gold", portalId: "p" };
  await waitlistAction(entry, event, { action: "hold", returnUrl: "https://x.test/e/e1/waitlist", member });
  assert.deepEqual([sum(), quote().total, quote().record.member.amount], [2200, 2200, 20]);
});

test("the guest sees their place and what holding a card would cost, but never ids or the link", () => {
  const view = waitlistView(entry, event);
  assert.deepEqual([view.state, view.place, view.quantity, view.ticket, view.canHold, view.amount, view.currency], ["waiting", 1, 2, "Adult", true, 40, "cad"]);
  assert.ok(new Date(view.holdEnds) > new Date());
  assert.ok(!JSON.stringify(view).includes("secret") && !JSON.stringify(view).includes("w1"));
  const later = waitlistView({ ...entry, place: 5 }, event);
  assert.deepEqual([later.canHold, later.holdFirst], [false, 2]);
  assert.equal(waitlistView({ ...entry, here: false }, event).state, "left");
  assert.equal(waitlistView({ ...entry, here: false, state: "booked", order_id: "o1" }, event).state, "booked");
});

test("holding a card opens a payment that only holds it, marked with the guest and the agreed price", async () => {
  const result = await act("hold");
  assert.equal(result.body.payment.sessionId, "cs_1");
  assert.equal(g.sent.holdOnly, true);
  assert.deepEqual(g.sent.items, [{ name: "Adult · Gala", amount: 2000, quantity: 2 }]);
  const { metadata } = g.sent;
  assert.deepEqual(
    [metadata.waitlistEntry, metadata.waitlistKind, metadata.eventId, metadata.price, metadata.unitPrice, metadata.quantity, metadata.currency, metadata.skipReg],
    ["w1", "hold", "e1", "20", "20", "2", "cad", "1"],
  );
  assert.equal(entry.state, "waiting", "nothing is recorded until the card is held");
});

test("people outside the range, or already holding, can't open a hold", async () => {
  entry.place = 3;
  assert.equal((await act("hold")).status, 409);
  Object.assign(entry, { place: 1, state: "held" });
  assert.equal((await act("hold")).status, 409);
  assert.equal(g.sent, null);
});

test("claiming an offer opens an ordinary payment that closes soon, and keeps the offer until then", async () => {
  Object.assign(entry, { state: "offered", offer_until: soon(5) });
  const result = await act("claim");
  assert.equal(result.status, 200);
  assert.ok(!g.sent.holdOnly);
  assert.ok(g.sent.expiresAt > Date.now() + 30 * 60_000);
  assert.ok(new Date(entry.pay_until).getTime() > g.sent.expiresAt, "the place is kept a little longer than the payment can take");
  assert.deepEqual([entry.pay_channel, entry.pay_ref, g.sent.metadata.waitlistKind], ["acct_1", "cs_1", "offer"]);
});

test("PayPal is offered beside the card form, for a hold as for a claim", async () => {
  const also = { kind: "gateway", organizationId: "o1", provider: "paypal" };
  g.checkoutChannel = async () => ({ channel: { kind: "gateway", organizationId: "o1", provider: "square" }, also });
  Object.assign(entry, { state: "offered", offer_until: soon(5) });
  await act("claim");
  assert.deepEqual([g.sent.channel.provider, g.sent.also], ["square", also]);
});

test("an offer that ended can't be claimed", async () => {
  Object.assign(entry, { state: "offered", offer_until: soon(-1) });
  assert.equal((await act("claim")).status, 409);
  assert.equal(g.sent, null);
});

test("claiming again closes the first payment, so one place is never paid for twice", async () => {
  Object.assign(entry, { state: "offered", offer_until: soon(5), pay_channel: "acct_1", pay_ref: "cs_0" });
  await act("claim");
  assert.deepEqual(g.closed, [["acct_1", "cs_0", true]]);
  assert.ok(g.sent);
});

test("if that first payment had gone through, it's booked instead of asking for another", async () => {
  Object.assign(entry, { state: "offered", offer_until: soon(5), pay_channel: "acct_1", pay_ref: "cs_0" });
  g.loadPayment = async () => ({ payment: { key: "cs_0" } });
  g.settleWaitlistPayment = async () => (Object.assign(entry, { state: "booked", order_id: "o1" }), { ok: true });
  const result = await act("claim");
  assert.deepEqual([result.body.state, g.sent], ["booked", null]);
});

test("a payment that couldn't be opened doesn't keep an ended offer alive", async () => {
  Object.assign(entry, { state: "offered", offer_until: soon(5) });
  g.startCheckout = async () => { throw new Error("Stripe is down"); };
  await assert.rejects(act("claim"));
  assert.equal(entry.pay_until, null);
});

test("leaving and letting a card go answer with where the guest stands now", async () => {
  Object.assign(entry, { state: "held", hold_until: soon(), amount: 40, currency: "cad" });
  assert.deepEqual([waitlistView(entry, event).amount, (await act("release")).body.state], [40, "waiting"]);
  g.leaveWaitlist = async () => Object.assign(entry, { state: "left", here: false }) && "left";
  assert.equal((await act("leave")).body.state, "left");
  assert.equal((await act("nonsense")).status, 400);
});

test("joining stops when one network or the whole list gets too many sign-ups", async () => {
  const join = () => joinWaitlist(event, { name: "Ada", email: "ada@x.test", ticketId: "a", quantity: 1 });
  for (const which of ["waitlist-join:", "waitlist-join-event:"]) {
    g.full = (key) => key.startsWith(which);
    assert.equal((await join()).status, 429);
  }
  assert.equal(g.joined, undefined);
});

test("somebody the page is locked for hears only that", async () => {
  g.refusal = { code: "private", status: 403, error: "This event is private." };
  const result = await joinWaitlist(event, { name: "Ada", email: "ada@x.test", ticketId: "none", quantity: 1 });
  assert.deepEqual([result.status, result.body.error], [403, "This event is private."]);
});
