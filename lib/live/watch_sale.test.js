import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// What the Watch page and the portal show each kind of visitor for something sold on its own.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/agenda/server": js("export const holdsPlace=async()=>false;"),
  "@/lib/conference/db": js("export const rows=async(q)=>{const {data,error}=await q;if(error)throw new Error(error.message);return data??[];};export const eventById=async(sb,id)=>globalThis.__watch.events.find((e)=>e.id===id)||null;export const recordById=async()=>null;"),
  "@/lib/conference/links": js("export const isId=()=>true;"),
  "@/lib/conference/mail": js("export const p=(t)=>t;export const factTable=()=>'';export const organizerName=async()=>'';"),
  "@/lib/email/client": js("export const sendSuiteEmail=async()=>({ok:true});"),
  "@/lib/events/page_access/server": js("export const eventGate=async()=>({found:false});"),
  "@/lib/events/page_access/blocked": js("export const anyBlocked=async()=>false;"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async(id)=>({id,projectId:'p1',currency:'gbp',tax:null});"),
  "@/lib/events/currencies": js("export const eventCurrency=(e)=>e.currency;"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'';"),
  "@/lib/memberships/checkout": js("export const findMembershipSession=async()=>null;"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async()=>{globalThis.__watch.opened+=1;return 'https://pay.test/1';};"),
  "@/lib/pay/return_payment": js("export const returnPayment=async()=>{};"),
  "@/lib/pay/server": js("export const saleChannel=async()=>({channel:{kind:'demo'}});export const projectCurrency=async()=>'usd';export const projectPayments=async()=>({});export const confirmChannel=async()=>true;export const stripeForChannel=()=>({});"),
  "@/lib/portal/grants": js("export const loadMemberGrants=async()=>globalThis.__watch.grants;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__watch.db;"),
  "@/lib/supabase/select_all": js("export const selectAll=(f)=>f();"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier === "./presence.js") return { url: js("export const presenceStatsByRoom=async()=>({});"), shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { buyRoom, loadWatch, openRoom, ticketItems } = await import("./watch_server.js");
const { listForSale } = await import("../portal/for_sale.js");
const { getMemberPlayable, listMemberRooms } = await import("../portal/live.js");
const { listMemberWatchlist } = await import("../portal/watch.js");

const ahead = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
const get = (row, path) => (path === "config->>eventId" ? row.config?.eventId : row[path]);

function table(w, name) {
  const tests = [];
  const only = (check) => (tests.push(check), q);
  const q = {
    select: () => q, order: () => q, limit: () => q,
    insert: () => ({ select: async () => ({ data: [{ id: "new" }], error: null }) }),
    eq: (k, v) => only((r) => get(r, k) === v),
    neq: (k, v) => only((r) => get(r, k) !== v),
    is: (k, v) => only((r) => (r[k] ?? null) === v),
    not: (k) => only((r) => (r[k] ?? null) !== null),
    in: (k, list) => only((r) => list.includes(r[k])),
    contains: (k, v) => only((r) => (r.config?.eventIds || []).includes(v.eventIds[0])),
    then: (done, fail) => Promise.resolve({ data: (w.tables[name] || []).filter((r) => tests.every((t) => t(r))), error: null }).then(done, fail),
  };
  return q;
}

const SOLD = { free: false, purchase: { enabled: true, price: 10 }, rental: { enabled: true, price: 4, days: 2 } };
const film = (extra = {}) => ({ id: "film", project_id: "p1", module: "recording", name: "Keynote", status: "Published", config: { eventIds: ["e1"], videoUrl: "https://youtu.be/x", access: SOLD }, ...extra });
const paid = (extra = {}) => ({ id: "b1", project_id: "p1", event_id: "e1", record_id: "film", buyer_email: "ada@buyer.test", kind: "buy", status: "paid", expires_at: null, ...extra });

function world({ items = [film()], purchases = [], places = [], guestOf = [], grants = null } = {}) {
  const w = {
    opened: 0, grants, events: [{ id: "e1", project_id: "p1", name: "Expo", metadata: {} }],
    tables: { conference_records: items, room_purchases: purchases, room_places: places, recording_captions: [], events: [{ id: "e1", name: "Expo", project_id: "p1" }] },
  };
  w.db = {
    from: (name) => table(w, name),
    rpc: async (name) => ({ data: name === "events_of_guest" ? guestOf.map((event_id) => ({ event_id })) : name === "event_page_gate" ? { via: "public", draft: false } : [], error: null }),
  };
  globalThis.__watch = w;
  return w;
}
const visitor = (w, extra = {}) => ({ sb: w.db, event: w.events[0], emails: ["ada@buyer.test"], email: "ada@buyer.test", guest: false, staff: false, name: "Ada", ...extra });
const seen = async (w, extra) => (await loadWatch(visitor(w, extra))).items[0];
const MEMBER = { projectIds: ["p1"], planExpiry: { gold: null }, planName: { gold: "Gold" }, planIdsByProject: { p1: new Set(["gold"]) }, grants: [], events: { e1: { id: "e1", name: "Expo" } } };

test("someone without access sees both prices and can't open it", async () => {
  const w = world();
  for (const who of [{}, { emails: [], email: "" }, { guest: true }]) {
    const item = await seen(w, who);
    assert.equal(item.need, "buy");
    assert.deepEqual(item.sale, { buy: { amount: 1000, price: "£10.00", tax: "" }, rent: { amount: 400, price: "£4.00", tax: "", days: 2 } });
    assert.equal(item.owned, null);
    assert.ok(!JSON.stringify(item).includes("youtu.be"));
  }
  assert.equal((await openRoom(visitor(w), "film")).status, 403);
});

test("a buyer gets in and sees no price; a rental says when it ends, and is for sale again afterwards", async () => {
  let w = world({ purchases: [paid()] });
  let item = await seen(w);
  assert.deepEqual([item.need, item.sale, item.owned], ["", null, { kind: "buy", until: "" }]);
  assert.match((await openRoom(visitor(w), "film")).player.src, /youtube/);
  assert.equal((await buyRoom(visitor(w), { roomId: "film", kind: "buy", shown: 1000 }, "")).status, 409);

  const until = ahead(5);
  w = world({ purchases: [paid({ kind: "rent", expires_at: until })] });
  item = await seen(w);
  assert.deepEqual([item.need, item.sale, item.owned], ["", null, { kind: "rent", until }]);

  for (const over of [{ kind: "rent", expires_at: ahead(-1) }, { status: "refunded" }, { status: "returned" }, { status: "open" }, { buyer_email: "other@buyer.test" }, { record_id: "another" }]) {
    w = world({ purchases: [paid(over)] });
    assert.equal((await seen(w)).need, "buy", JSON.stringify(over));
  }
});

test("members and ticket holders never see a price where they get in free", async () => {
  const forMembers = film({ config: { ...film().config, access: { ...SOLD, membership: { enabled: true, planIds: ["gold"] } } } });
  let item = await seen(world({ items: [forMembers], grants: MEMBER, purchases: [paid({ kind: "rent", expires_at: ahead(5) })] }));
  assert.deepEqual([item.need, item.sale, item.owned], ["", null, null]);
  const alsoSold = film({ config: { ...film().config, access: { ...SOLD, free: true, sellToOthers: true } } });
  item = await seen(world({ items: [alsoSold] }), { guest: true });
  assert.deepEqual([item.need, item.sale], ["", null]);
  assert.equal((await seen(world({ items: [alsoSold] }))).need, "buy");
  // Left over from before selling existed.
  const old = film({ config: { ...film().config, access: { ...SOLD, free: true } } });
  item = await seen(world({ items: [old] }));
  assert.deepEqual([item.need, item.sale], ["ticket", null]);
});

test("buying goes by the saved price and opens the payment page", async () => {
  const w = world();
  assert.equal((await buyRoom(visitor(w), { roomId: "film", kind: "buy", shown: 1 }, "")).status, 409);
  assert.equal((await buyRoom(visitor(w), { roomId: "nope", kind: "buy", shown: 1000 }, "")).status, 404);
  assert.equal(w.opened, 0);
  assert.deepEqual(await buyRoom(visitor(w), { roomId: "film", kind: "rent", shown: 400 }, ""), { url: "https://pay.test/1" });
});

test("the portal offers what is locked and lists what was bought", async () => {
  let w = world({ guestOf: ["e1"] });
  const [offer] = await listForSale("Ada@buyer.test");
  assert.deepEqual([offer.id, offer.eventId, offer.sale.rent.days], ["film", "e1", 2]);
  assert.deepEqual(await listMemberWatchlist("ada@buyer.test"), []);
  assert.equal(await getMemberPlayable("ada@buyer.test", "film"), null);
  // Nobody is shown things from events they have nothing to do with.
  world();
  assert.deepEqual(await listForSale("ada@buyer.test"), []);

  const until = ahead(5);
  w = world({ guestOf: ["e1"], purchases: [paid({ kind: "rent", expires_at: until })] });
  assert.deepEqual(await listForSale("ada@buyer.test"), []);
  const [mine] = await listMemberWatchlist("ada@buyer.test");
  assert.deepEqual([mine.id, mine.planName, mine.expiresAt], ["film", "Rented", until]);
  assert.equal((await getMemberPlayable("ada@buyer.test", "film")).id, "film");
  assert.deepEqual(await ticketItems("ada@buyer.test"), []);
  assert.ok(w);

  const room = { id: "live", project_id: "p1", module: "webinar", name: "Talk", status: "Live", starts_at: ahead(-1), ends_at: ahead(1), config: { eventId: "e1", joinUrl: "https://zoom.us/j/1", access: SOLD } };
  world({ items: [room], purchases: [paid({ record_id: "live" })], places: [{ project_id: "p1", room_id: "live", round_id: null, email: "ada@buyer.test" }] });
  const [live] = await listMemberRooms("ada@buyer.test");
  assert.deepEqual([live.id, live.planName, live.openNow, live.needsRegistration], ["live", "Bought", true, false]);
  assert.equal((await getMemberPlayable("ada@buyer.test", "live")).id, "live");
});
