import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/events/page_access/server": js("export const eventGate=async()=>({});"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://events.test';"),
  "@/lib/guest_emails/copy": js("export const eventWhen=()=>'Friday 5 March';export const eventWhere=()=>'The Old Mill';"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__paper.sb;"),
};
const beside = {
  "./db.js": js("const w=()=>globalThis.__paper;export const eventById=async()=>w().event;export const recordById=async()=>w().paper;export const mergeConfig=async()=>w().paper;export const records=async()=>[];export const rows=async()=>[];export const savePortal=async()=>w().paper;"),
  "./files.js": js("export const listFiles=async()=>[];export const publicFile=(f)=>f;"),
  "./links.js": js("export const ensureLink=async()=>({id:'l1'});export const linkPath=()=>'/e/paper/token';export const markSent=async()=>null;"),
  "./mail.js": js("export const eventFacts=()=>'<facts>';export const organizerName=async()=>'Ada Events';export const p=(t)=>`<p>${t}</p>`;export const sendConferenceEmail=async(m)=>{globalThis.__paper.mail=m.mail;return{ok:true};};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (Object.hasOwn(beside, specifier) && context.parentURL?.endsWith("/paper_server.js")) return { url: beside[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { emailPaper, paperPage } = await import("./paper_server.js");

let w;
beforeEach(() => {
  w = globalThis.__paper = {
    gate: null,
    event: { id: "e1", project_id: "p1", name: "Summit", metadata: {} },
    paper: { id: "t1", project_id: "p1", name: "My talk", status: "Submitted", config: { eventId: "e1", email: "Ana@Example.test", authorName: "Ana" } },
  };
  w.sb = { rpc: async (name, args) => ((w.asked = args), { data: { lock: w.gate ? "" : "private", via: w.gate }, error: null }) };
});
const read = async () => {
  await emailPaper(w.sb, w.paper, { request: null });
  return [w.mail.body.includes("<facts>"), (await paperPage(w.sb, { subject_id: "t1" })).view.event];
};

test("an author sees the date and place of an event they can open", async () => {
  w.gate = "open";
  assert.deepEqual(await read(), [true, { name: "Summit", when: "Friday 5 March", where: "The Old Mill" }]);
  assert.deepEqual(w.asked.p_emails, ["ana@example.test"]);
});

test("for a locked event they stay out of the email and the page until the talk is accepted", async () => {
  assert.deepEqual(await read(), [false, { name: "Summit" }]);
  w.paper.status = "Accepted";
  assert.deepEqual(await read(), [true, { name: "Summit", when: "Friday 5 March", where: "The Old Mill" }]);
});
