import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const root = new URL("../../", import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (/^@\/lib\/(supabase|messaging|campaigns)\//.test(spec)) return { url: "data:text/javascript,export const selectAll=()=>[];export const loadOptouts=()=>new Map();export const loadSenders=()=>new Map();export const cleanEmail=(v)=>v;export const personFromFollower=(v)=>v;export const pickRecipients=()=>[];", shortCircuit: true };
    return spec.startsWith("@/") ? next(new URL(`${spec.slice(2)}.js`, root).href, ctx) : next(spec, ctx);
  },
});
const { tellFollowers } = await import("./followers.js");

const now = new Date("2027-01-02T12:00:00Z");
const published = { type: "event.published", project_id: "p1" };
const event = { id: "e1", visibility: "Public", status: "On Sale", event_date: "2027-02-01", metadata: {} };
const untouched = { from() { throw new Error("read"); } };
const tell = (over, item = published) => tellFollowers(untouched, item, { ...event, ...over }, { now });

test("only a newly published, public and coming event is news for followers", async () => {
  assert.equal(await tell({ visibility: "Unlisted" }), 0);
  assert.equal(await tell({ status: "Draft" }), 0);
  assert.equal(await tell({ event_date: "2027-01-01" }), 0);
  assert.equal(await tell({}, { ...published, type: "event.updated" }), 0);
  await assert.rejects(tell({}), /read/);
});

test("the other dates of a repeating event aren't announced again", async () => {
  assert.equal(await tell({ metadata: { occurrence: { sourceId: "e0" } } }), 0);
});
