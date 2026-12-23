import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const NextResponse={json:(body,init)=>Response.json(body,init)};"),
  "@/lib/control/profile": js("export const CONTROL_CAPABILITIES={edit:'events.event.edit'};"),
  "@/lib/net/return_url": js("export const ownBaseUrl=()=>'https://geiger.studio/events';"),
  "@/lib/sourcing/server": js("export const UUID_RE=/^[0-9a-f-]{36}$/;export const userClient=async()=>globalThis.__desk.session;"),
  "@/lib/staff_access/access": js("export const authorizeEventAction=async(...a)=>globalThis.__desk.authorize(...a);"),
  "@/lib/stripe/fulfill-checkout": js("export const sendTicketConfirmation=async(m)=>{globalThis.__desk.sent.push(m);return globalThis.__desk.result;};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { POST } = await import("../../app/api/orders/tickets-email/route.js");
const { ApiError } = await import("../staff_access/errors.js");

const ID = "9b2f6c1e-7a54-4d0b-8c3a-000000000001";
const ORDER = { id: ID, event_id: "e1", project_id: "p1", buyer_name: "Ada", buyer_email: "ada@example.test", ticket_name: "Adult", quantity: 2, total: 0, metadata: {} };

async function send({ order = ORDER, result = { ok: true }, authorize = () => {}, session = true, body = { orderId: ID } } = {}) {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: order, error: null }) };
  globalThis.__desk = { sent: [], result, authorize, session: session ? { user: { id: "u1" }, sb: { from: () => query, rpc: async () => ({}) } } : null };
  const response = await POST(new Request("https://geiger.studio/x", { method: "POST", body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json(), sent: globalThis.__desk.sent };
}

test("an organiser sends the tickets again", async () => {
  let asked;
  const { status, body, sent } = await send({ authorize: (...a) => { asked = a; } });
  assert.deepEqual([status, body], [200, { ok: true, status: "sent", to: "ada@example.test" }]);
  assert.deepEqual([sent[0].orderId, sent[0].eventUrl], [ID, "https://geiger.studio/events/e/e1"]);
  assert.deepEqual(asked, [{ kind: "staff", id: "u1" }, "e1", "events.event.edit"]);
});

test("switched off or failed emails say so", async () => {
  const off = await send({ result: { ok: false, skipped: true } });
  assert.deepEqual([off.status, off.body.ok, off.body.status], [200, false, "off"]);
  assert.equal((await send({ result: { ok: false } })).body.status, "failed");
});

test("nothing is sent when it shouldn't be", async () => {
  const at = new Date(Date.now() - 1000).toISOString();
  const denied = () => { throw new ApiError("forbidden", 403, "You don't have permission to do that."); };
  for (const [input, status] of [
    [{ order: { ...ORDER, buyer_email: "" } }, 409],
    [{ order: { ...ORDER, metadata: { ticketEmail: { at } } } }, 429],
    [{ authorize: denied }, 403],
    [{ session: false }, 401],
    [{ order: null }, 404],
    [{ body: { orderId: "1" } }, 400],
  ]) {
    const got = await send(input);
    assert.deepEqual([got.status, got.body.ok, got.sent.length], [status, false, 0]);
  }
});
