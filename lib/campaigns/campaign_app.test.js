import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

// What Geiger Campaign is told about a campaign made here: who should get it, and who said no.
const PROJECT = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "aaaaaaaa-0000-4000-8000-000000000002";
const EVENT = "bbbbbbbb-0000-4000-8000-000000000001";
const SEGMENT = "cccccccc-0000-4000-8000-000000000001";
const fake = { tables: {}, guests: [], segments: [], calls: [], orders: [], stops: [] };
globalThis.__campaignApp = fake;

function from(table) {
  const where = [];
  const rows = () => (fake.tables[table] || []).filter((r) => where.every((w) => w(r)));
  const q = { then: (ok) => Promise.resolve({ data: rows(), error: null }).then(ok), maybeSingle: async () => ({ data: rows()[0] || null, error: null }), range: async (a, b) => ({ data: rows().slice(a, b + 1), error: null }) };
  for (const name of ["select", "order"]) q[name] = () => q;
  q.eq = (k, v) => { where.push((r) => r[k] === v); return q; };
  q.is = (k, v) => { where.push((r) => (r[k] ?? null) === v); return q; };
  q.in = (k, list) => { where.push((r) => list.includes(r[k])); return q; };
  return q;
}
fake.db = {
  from,
  schema: () => ({ from }),
  rpc: async (fn, args) => {
    fake.calls.push([fn, args]);
    return { data: fn === "guest_email_context" ? { orders: fake.orders } : fn === "campaign_stops" ? fake.stops : 1, error: null };
  },
};

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__campaignApp.db;"),
  "@/lib/supabase/contacts": js("export const listGuests=async()=>globalThis.__campaignApp.guests;export const normalizeContact=(r)=>r;"),
  "@/lib/supabase/segments": js("export const listSegments=async()=>globalThis.__campaignApp.segments;export const isSegmentMember=(s,c)=>s.ids.includes(c.id);"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://x.test/events';"),
};
registerHooks({
  resolve(spec, ctx, next) {
    if (Object.hasOwn(mocks, spec)) return { url: mocks[spec], shortCircuit: true };
    return spec.startsWith("@/") ? next(new URL(`${spec.slice(2)}.js`, root).href, ctx) : next(spec, ctx);
  },
});
const audienceRoute = await import("../../app/e/m/campaigns/audience/route.js");
const unsubscribeRoute = await import("../../app/e/m/campaigns/unsubscribe/route.js");

const guest = (email, { status = "Confirmed", eventId = EVENT, name = "", contact = null } = {}) => ({ contactId: contact?.id || null, contact, name, email, phone: "", tags: [], events: [{ eventId, status }], eventIds: [eventId] });
const contact = (id, more = {}) => ({ id, project_id: PROJECT, name: id, email: `${id}@x.test`, consentEmail: true, blocked: false, tags: [], ...more });

beforeEach(() => {
  process.env.EVENTS_CAMPAIGN_SECRET = "s3cret";
  Object.assign(fake, {
    calls: [], orders: [], stops: [], segments: [{ id: SEGMENT, ids: ["c1"] }],
    guests: [guest("ada@x.test", { name: "Ada Love Lace" }), guest("bo@x.test", { status: "Checked-in" }), guest("cy@x.test", { status: "Pending" }), guest("di@x.test", { eventId: "another" })],
    tables: {
      events: [{ id: EVENT, project_id: PROJECT, name: "Opening Night", status: "Published", date: "2030-05-01", start_time: "19:00", timezone: "UTC", venue: "Dock", city: "Leeds", organizer: "Org" }],
      projects: [{ id: PROJECT, name: "Market" }],
      campaign_settings: [{ project_id: PROJECT, config: { deliverability: { fromName: "Night Market", replyTo: "hi@market.test", footerAddress: "5 Dock Rd" } } }],
      contacts: [contact("c1"), contact("c2", { consentEmail: false }), contact("c3")],
      organiser_followers: [{ id: "f1", project_id: PROJECT, email: "fan@x.test", name: "Fan" }],
      message_optouts: [],
    },
  });
});

const post = (route, body, authorization = "Bearer s3cret") =>
  route.POST(new Request("https://x.test/e/m/campaigns", { method: "POST", headers: authorization ? { authorization } : {}, body: typeof body === "string" ? body : JSON.stringify(body) }));
const people = async (audience, more = {}) => {
  const response = await post(audienceRoute, { projectId: PROJECT, want: "people", audience, ...more });
  return { status: response.status, ...(await response.json()) };
};
const emails = (answer) => answer.people.map((p) => p.email);

test("nobody gets an answer without the shared secret", async () => {
  for (const route of [audienceRoute, unsubscribeRoute]) {
    for (const authorization of ["", "Bearer wrong", "Bearer ", "s3cret"]) assert.equal((await post(route, { projectId: PROJECT, want: "people", audience: { source: "contacts" } }, authorization)).status, 401);
    assert.equal((await post(route, "not json")).status, 400);
    assert.equal((await post(route, { projectId: "nope" })).status, 400);
    delete process.env.EVENTS_CAMPAIGN_SECRET;
    const off = await post(route, { projectId: PROJECT }, "Bearer undefined");
    assert.equal(off.status, 503);
    assert.equal((await off.json()).code, "not_configured");
    process.env.EVENTS_CAMPAIGN_SECRET = "s3cret";
  }
  assert.deepEqual(fake.calls, []);
});

test("guests of an event, with their ticket, the sender and the event's details", async () => {
  fake.orders = [{ buyer_email: "ADA@x.test", ticket_name: "VIP", cancelled_at: null }, { buyer_email: "bo@x.test", ticket_name: "Gold", cancelled_at: "2030-01-01" }];
  const answer = await people({ source: "event", guests: "going" }, { eventId: EVENT });
  assert.deepEqual(answer.people, [{ email: "ada@x.test", firstName: "Ada", lastName: "Love Lace", values: { ticket_type: "VIP" } }, { email: "bo@x.test", firstName: "", lastName: "" }]);
  assert.deepEqual(answer.sender, { name: "Night Market", replyTo: "hi@market.test", address: "5 Dock Rd" });
  assert.equal(answer.values.event_name, "Opening Night");
  assert.equal(answer.values.event_link, `https://x.test/events/e/${EVENT}`);
  assert.equal(answer.values.venue, "Dock, Leeds");
  assert.equal(answer.event.cancelled, false);
  assert.equal(answer.next, null);
  assert.deepEqual(emails(await people({ source: "event", guests: "pending" }, { eventId: EVENT })), ["cy@x.test"]);
});

test("another workspace's event is refused, a cancelled one is marked", async () => {
  fake.tables.events[0].project_id = OTHER;
  const refused = await people({ source: "event" }, { eventId: EVENT });
  assert.equal(refused.status, 409);
  assert.match(refused.error, /isn't in this workspace/);
  Object.assign(fake.tables.events[0], { project_id: PROJECT, status: "Cancelled" });
  assert.equal((await people({ source: "event" }, { eventId: EVENT })).event.cancelled, true);
});

test("followers, contacts who agreed, and segments; anyone who said no is counted, not named", async () => {
  fake.tables.message_optouts = [{ id: "o1", project_id: PROJECT, channel: "email", address: "c3@x.test", reason: "unsubscribed" }];
  assert.deepEqual(emails(await people({ source: "followers" })), ["fan@x.test"]);
  const contacts = await people({ source: "contacts" });
  assert.deepEqual(emails(contacts), ["c1@x.test"]);
  assert.deepEqual(contacts.counts, { total: 3, reasons: [{ key: "no_consent", people: 1 }, { key: "unsubscribed", people: 1 }] });
  assert.ok(!JSON.stringify(contacts).includes("c3@x.test"));
  assert.deepEqual(emails(await people({ source: "contacts", consentOnly: false })), ["c1@x.test", "c2@x.test"]);
  assert.deepEqual(emails(await people({ source: "segment", segmentId: SEGMENT })), ["c1@x.test"]);
  for (const audience of [{}, { source: "all" }, { source: "segment" }, { source: "event" }]) assert.equal((await people(audience)).status, 409);
});

test("an invitation can leave out whoever is going already", async () => {
  fake.tables.contacts.push(contact("ada"));
  assert.deepEqual(emails(await people({ source: "contacts" }, { eventId: EVENT })), ["ada@x.test", "c1@x.test", "c3@x.test"]);
  assert.deepEqual(emails(await people({ source: "contacts", skipGoing: true }, { eventId: EVENT })), ["c1@x.test", "c3@x.test"]);
});

test("pages follow the address, so a late buyer is neither missed nor repeated", async () => {
  fake.guests = ["e", "b", "d", "a"].map((n) => guest(`${n}@x.test`));
  const first = await people({ source: "event" }, { eventId: EVENT, limit: 2 });
  assert.deepEqual([emails(first), first.next], [["a@x.test", "b@x.test"], "b@x.test"]);
  fake.guests.push(guest("c@x.test"), guest("aa@x.test"));
  const second = await people({ source: "event" }, { eventId: EVENT, limit: 10, after: first.next });
  assert.deepEqual([emails(second), second.next], [["c@x.test", "d@x.test", "e@x.test"], null]);
});

test("the details alone name nobody", async () => {
  const response = await post(audienceRoute, { projectId: PROJECT, eventId: EVENT, want: "details", audience: { source: "event" } });
  const answer = await response.json();
  assert.deepEqual(Object.keys(answer).sort(), ["event", "sender", "values"]);
});

test("opt-outs are answered and taken over, and only the known kinds", async () => {
  fake.stops = [{ address: "a@x.test", reason: "unsubscribed", source: "campaign" }, { address: "b@x.test", reason: "blocked", source: null }];
  const asked = await (await post(unsubscribeRoute, { projectId: PROJECT, check: ["a@x.test", "b@x.test"] })).json();
  assert.deepEqual(asked.stop, [{ address: "a@x.test", reason: "unsubscribed", from: "campaign" }, { address: "b@x.test", reason: "blocked" }]);
  fake.calls = [];
  await post(unsubscribeRoute, { projectId: PROJECT, changes: [{ email: "a@x.test", change: "unsubscribed" }, { email: "b@x.test", change: "subscribed" }, { change: "bounced" }] });
  assert.deepEqual(fake.calls, [["campaign_changes", { p_project: PROJECT, p_changes: [{ email: "a@x.test", change: "unsubscribed" }] }]]);
  assert.equal((await post(unsubscribeRoute, { projectId: PROJECT })).status, 400);
  assert.equal((await post(unsubscribeRoute, { projectId: PROJECT, check: Array(1001).fill("a@x.test") })).status, 400);
});
