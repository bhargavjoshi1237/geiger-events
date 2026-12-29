import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

import { openItems, readPath, syncCheck } from "../draft_check.js";
import { dayGap, isDated, moveDate, showDate } from "./dates.js";
import { PLACES, placeOf } from "./places.js";
import { moveWaiting, nextName, planReuse, priceText, waitingDates } from "./plan.js";

const OLD = "7d0c6a52-94c1-4f0e-9a51-3f1c9a5b2e10";
const NEW = "b1f6d0a4-2c37-4a7e-8a36-0d9f3c1e7a22";
const event = { id: OLD, name: "Summer Gala 2026", date: "2026-06-13", summary: "Back for 2026 at the Old Mill." };
const metadata = {
  payments: { currency: "gbp" },
  location: { ends: "2026-06-14T01:00", doorsOpen: "18:30" },
  rsvp: { deadline: "2026-06-01" },
  tickets: [
    { id: "t1", name: "Standard", price: 25, qty: 200, releases: [{ id: "r1", startAt: "2026-03-01T09:00", endAt: "2026-04-01T09:00" }] },
    { id: "t2", name: "Volunteer", price: 0, qty: 20 },
  ],
  faq: [{ id: "f1", q: "Where do I park?", a: "See https://oldmill.example/parking." }, { id: "f2", q: "When is it?", a: "Saturday 13th June, from 7pm." }],
  guests: [{ id: "g1", name: "Ana Diaz", image: "https://cdn.example/ana.jpg" }],
  accessCodes: [{ id: "c1", code: "PRESS" }, { id: "c2", code: "CREW" }],
  sponsorship: { spots: [{ id: "s1", name: "Gold", price: 500, fills: [{ id: "x", amount: 450, sponsor: { name: "Acme", website: "https://acme.example" } }] }] },
  map: { photo: { url: "https://cdn.example/mill", fetchedAt: "2026-02-02T10:00:00Z" } },
};
const plan = (options) => planReuse({ event, metadata }, { id: NEW, now: "2026-12-29T10:00:00.000Z", ...options });
const planOf = (meta, { ticketTypes, ...options } = {}) => planReuse({ event: { ...event, summary: "" }, metadata: meta, ticketTypes }, { id: NEW, date: "2027-06-12", now: "2026-12-29T10:00:00.000Z", ...options });
const inGroup = (check, group) => check.items.filter((item) => item.group === group);

test("dates move by whole days across months, leap years and clock changes", () => {
  assert.equal(dayGap("2026-06-13", "2027-06-12"), 364);
  assert.equal(moveDate("2026-03-28T23:30", 1), "2026-03-29T23:30");
  assert.equal(moveDate("2027-02-28", 366), "2028-02-29");
  assert.equal(moveDate("2026-06-13", null), "");
  assert.equal(showDate("2027-06-12T01:00"), "Jun 12, 2027, 01:00");
});

test("every stored date moves by the same gap as the event", () => {
  const { metadata: next } = plan({ date: "2027-06-12" });
  assert.equal(next.location.ends, "2027-06-13T01:00");
  assert.equal(next.location.doorsOpen, "18:30");
  assert.equal(next.rsvp.deadline, "2027-05-31");
  assert.equal(next.tickets[0].releases[0].startAt, "2027-02-28T09:00");
  assert.equal(next.map.photo.fetchedAt, "2026-02-02T10:00:00Z");
  assert.equal(metadata.rsvp.deadline, "2026-06-01");
});

test("each moved date is listed with the old one beside it", () => {
  const dates = inGroup(plan({ date: "2027-06-12" }).check, "Dates");
  assert.deepEqual(dates.map((d) => [d.label, d.value, d.note, d.section]), [
    ["Location (ends)", "Jun 13, 2027, 01:00", "Was Jun 14, 2026, 01:00", "location"],
    ["RSVP (deadline)", "May 31, 2027", "Was Jun 1, 2026", "rsvp"],
    ["Tickets: Standard (starts)", "Feb 28, 2027, 09:00", "Was Mar 1, 2026, 09:00", "releases"],
    ["Tickets: Standard (ends)", "Mar 31, 2027, 09:00", "Was Apr 1, 2026, 09:00", "releases"],
  ]);
});

test("only a full date or date and time moves; text that starts with one is kept", () => {
  for (const value of ["2026-06-13", "2026-06-13T19:00", "2026-06-13 19:00", "2026-06-13T19:00:00.000Z", "2026-06-13T19:00:00+01:00"]) assert.equal(isDated(value), true, value);
  for (const value of ["2026-06-13 Doors at 7, bring ID", "2026-06-13T", "2026-06-13 to 2026-06-14", "2026-06"]) assert.equal(isDated(value), false, value);
  const { metadata: next, check } = planOf({ guidelines: ["2026-06-13 Doors at 7, bring ID"] }, { date: "2026-09-12" });
  assert.deepEqual(next.guidelines, ["2026-06-13 Doors at 7, bring ID"]);
  assert.deepEqual(inGroup(check, "Old dates in your text").map((i) => i.find), [["2026-06-13"]]);
});

test("a record of when a page was clipped stays as it was", () => {
  const clip = { source: { url: "https://x.example", capturedAt: "2026-02-02T10:00:00Z" } };
  assert.deepEqual(planOf({ schedule: [{ id: "s1", clip }] }).metadata.schedule[0].clip, clip);
});

test("without a new date the old ones are cleared, kept aside and all asked for", () => {
  const { metadata: next, check } = plan({ date: "" });
  assert.equal(next.rsvp.deadline, "");
  assert.equal(check.items[0].id, "date");
  const dates = inGroup(check, "Dates");
  assert.equal(dates.length, 4);
  for (const item of [check.items[0], ...dates]) assert.deepEqual([item.mark, item.state, Boolean(item.optional)], ["needed", "open", false], item.label);
  assert.deepEqual([dates[1].value, dates[1].old, dates[1].was], ["No date", "2026-06-01", ""]);
});

test("picking the date later moves the kept dates by the same gap and leaves them to confirm", () => {
  const { metadata: next, check } = plan({ date: "" });
  const draft = { ...event, id: NEW, ...next, rsvp: { deadline: "2027-05-20" }, date: "2027-06-12" };
  const { draftCheck, ...patch } = moveWaiting(syncCheck(check, draft), draft);
  assert.deepEqual(Object.keys(patch).sort(), ["location", "tickets"]);
  assert.equal(patch.location.ends, "2027-06-13T01:00");
  assert.equal(patch.location.doorsOpen, "18:30");
  assert.deepEqual([patch.tickets[0].releases[0].startAt, patch.tickets[0].releases[0].endAt], ["2027-02-28T09:00", "2027-03-31T09:00"]);
  const saved = { ...draft, ...patch };
  assert.equal(syncCheck(draftCheck, saved), draftCheck);
  const open = openItems(draftCheck).filter((item) => item.group === "Dates");
  assert.deepEqual(open.map((item) => [item.mark, item.value, item.note]), [
    ["carried", "Jun 13, 2027, 01:00", "Was Jun 14, 2026, 01:00"],
    ["carried", "Feb 28, 2027, 09:00", "Was Mar 1, 2026, 09:00"],
    ["carried", "Mar 31, 2027, 09:00", "Was Apr 1, 2026, 09:00"],
  ]);
  assert.deepEqual(moveWaiting(draftCheck, saved), { draftCheck });
  assert.deepEqual(moveWaiting(check, { ...draft, date: "" }), { draftCheck: check });
});

test("correcting the event date offers to move the dates again", () => {
  const { metadata: next, check } = plan({ date: "2027-06-19" });
  const right = { ...event, id: NEW, ...next, date: "2027-06-12" };
  assert.equal(waitingDates(check, { ...right, date: "2027-06-19" }).length, 0);
  const { draftCheck, ...patch } = moveWaiting(check, right);
  assert.equal(patch.rsvp.deadline, plan({ date: "2027-06-12" }).metadata.rsvp.deadline);
  assert.equal(waitingDates(draftCheck, right).length, 0);
  // A date changed by hand is that person's answer and stays put.
  const byHand = { ...right, rsvp: { deadline: "2027-05-20" } };
  assert.equal(moveWaiting(syncCheck(check, byHand), byHand).rsvp, undefined);
});

test("copying a draft that never got its date works from the dates of the event before it", () => {
  const first = plan({ date: "" });
  const again = (date) => planReuse({ event: { ...event, id: "d1", date: "", summary: first.summary }, metadata: first.metadata, check: first.check }, { id: NEW, date, now: "2026-12-29T10:00:00.000Z" });
  const dated = again("2027-06-12");
  assert.deepEqual(dated.metadata, plan({ date: "2027-06-12" }).metadata);
  assert.deepEqual(dated.check.items.map((item) => [item.label, item.value]), plan({ date: "2027-06-12" }).check.items.map((item) => [item.label, item.value]));
  assert.deepEqual(dated.check.from.events, ["d1", OLD]);
  const undated = again("");
  assert.equal(undated.check.from.date, event.date);
  assert.equal(inGroup(undated.check, "Dates").every((item) => item.old), true);
});

test("copying a draft keeps asking about what was still open on it", () => {
  const info = { info: { note: "Doors open 13 June 2026" } };
  const first = planReuse({ event: { ...event, summary: "" }, metadata: info }, { id: "d1", date: "2027-06-12" });
  const copyOf = (check, metadata = first.metadata) => planReuse({ event: { ...event, id: "d1", date: "2027-06-12", summary: "" }, metadata, check }, { id: NEW, date: "2028-06-10" }).check;
  const old = (check) => check.items.filter((item) => item.find?.includes("13 June"));
  assert.equal(old(copyOf(first.check)).length, 1);
  assert.equal(old(copyOf({ ...first.check, items: first.check.items.map((item) => ({ ...item, state: "done" })) })).length, 0);
  assert.equal(old(copyOf(first.check, { info: { note: "Doors open at six" } })).length, 0);
});

test("dates of a past event that never had a date itself can be left out", () => {
  const { check } = planReuse({ event: { id: OLD, name: "Talk", date: "" }, metadata: { rsvp: { deadline: "2026-06-01" } } }, { id: NEW, date: "2027-01-05" });
  assert.deepEqual(check.items.map((item) => [item.mark, item.optional, item.note]), [["needed", true, "Was Jun 1, 2026. Left empty, it sets no limit."]]);
});

test("a wave that was opened by hand starts closed again", () => {
  const releases = [{ id: "r1", startMode: "manual", released: true }, { id: "r2", startMode: "manual" }];
  assert.deepEqual(planOf({ tickets: [{ id: "t1", releases }] }).metadata.tickets[0].releases.map((r) => r.released), [false, false]);
});

test("paid prices are listed in the event's currency, free ones and sponsor deals are not", () => {
  const prices = inGroup(plan({ date: "2027-06-12" }).check, "Prices");
  assert.deepEqual(prices.map((p) => [p.label, p.value]), [["Tickets: Standard", "£25"], ["Sponsors: Gold", "£500"]]);
  assert.equal(priceText(12.5, "eur"), "€12.50");
});

test("early-bird, group and donation settings are listed with the prices", () => {
  const { check } = planOf({
    payments: { currency: "gbp" },
    earlybird: { mode: "percent", percent: 15, amount: 0 },
    groupPurchase: { minSeats: 5, discountPercent: 10 },
    donation: { suggestedAmounts: [5, 10], minAmount: 1 },
  });
  assert.deepEqual(inGroup(check, "Prices").map((p) => [p.label, p.value, p.section]), [
    ["Early bird", "15% off", "earlybird"], ["Group purchase", "10% off", "group"],
    ["Donation (suggested)", "£5, £10", "donation"], ["Donation (minimum)", "£1", "donation"],
  ]);
  assert.deepEqual(inGroup(planOf({ earlybird: { mode: "flat", percent: 15, amount: 5 } }).check, "Prices").map((p) => p.value), ["$5"]);
});

test("links are listed and pictures are ignored", () => {
  assert.deepEqual(inGroup(plan({ date: "2027-06-12" }).check, "Links").map((l) => l.value), ["https://oldmill.example/parking"]);
});

test("a link used in two places is listed at both, and once per text", () => {
  const link = "https://tickets.example/gala";
  const { check } = planOf({ description: `Book at ${link}. Really, ${link}!`, faq: [{ id: "f1", q: "Where?", a: link }] });
  assert.deepEqual(inGroup(check, "Links").map((l) => [l.label, l.value]), [["Description", link], ["FAQ: Where?", link]]);
  const draft = { description: "Book at the door", faq: [{ id: "f1", q: "Where?", a: link }] };
  assert.deepEqual(openItems(syncCheck(check, draft)).map((l) => l.label), ["FAQ: Where?"]);
});

test("link fields count as links however they were typed", () => {
  const { check } = planOf({
    ctas: { items: [
      { id: "c1", label: "Watch", url: "zoom.us/j/1" }, { id: "c2", label: "Offers", url: "/offers" }, { id: "c3", label: "Ask", url: "mailto:hi@x.example" },
      { id: "c4", label: "Tickets", url: "#tickets" }, { id: "c5", label: "Cover", url: "{{event.coverUrl}}" },
    ] },
    hybrid: { joinLink: "meet.example.com/abc" },
  });
  assert.deepEqual(inGroup(check, "Links").map((l) => l.value), ["zoom.us/j/1", "/offers", "mailto:hi@x.example", "meet.example.com/abc"]);
});

test("links to the past event's own pages point at the new one, anything else naming it is listed", () => {
  const { metadata: next, check } = planOf({
    ctas: { items: [{ id: "c1", label: "Packages", url: `/e/${OLD}/packages` }, { id: "c2", label: "Form", url: `https://forms.example/?event=${OLD}` }] },
    description: `[Sponsor us](/e/${OLD}/sponsor)`,
    sectionNotes: { about: `Quote ${OLD} at the desk` },
    guests: [{ id: "g1", name: "Ana", image: `https://cdn.example/products/events/${OLD}/ana.jpg` }],
  });
  assert.equal(next.ctas.items[0].url, `/e/${NEW}/packages`);
  assert.equal(next.description, `[Sponsor us](/e/${NEW}/sponsor)`);
  assert.equal(next.guests[0].image, `https://cdn.example/products/events/${OLD}/ana.jpg`);
  assert.deepEqual(inGroup(check, "Links").map((l) => l.label), ["Buttons: Form", "Section notes"]);
  assert.equal(planReuse({ event: { ...event, summary: `See /e/${OLD}` }, metadata: {} }, { id: NEW }).summary, `See /e/${NEW}`);
});

test("text that still mentions the old year or day is listed", () => {
  const found = inGroup(plan({ date: "2027-06-12" }).check, "Old dates in your text");
  assert.deepEqual(found.map((f) => f.label), ["Summary", "FAQ: When is it?"]);
  assert.match(found[1].value, /13th June/);
  const sameYear = inGroup(plan({ date: "2026-09-12" }).check, "Old dates in your text");
  assert.deepEqual(sameYear.map((f) => f.label), ["FAQ: When is it?"]);
});

test("every way of writing the old day is found", () => {
  const september = { ...event, name: "Gala", summary: "", date: "2026-09-12" };
  for (const text of ["12 September", "Sept 12", "Sept. 12th", "Sep 12", "12-13 September", "12th to 13th Sept", "11 & 12 September", "2026-09-12"]) {
    const { check } = planReuse({ event: september, metadata: { description: `Join us ${text} in Leeds` } }, { id: NEW, date: "2026-11-07" });
    assert.equal(inGroup(check, "Old dates in your text").length, 1, text);
  }
  const { check } = planReuse({ event: september, metadata: { description: "Join us 21 September, or 12 October" } }, { id: NEW, date: "2026-11-07" });
  assert.deepEqual(check.items, []);
});

test("all mentions in one text are shown and all have to go", () => {
  const description = `Gala 2026 is back. ${"Good food and music. ".repeat(10)}Doors open 13 June at 7. ${"Bring friends. ".repeat(10)}See you in 2026!`;
  const [item, ...more] = inGroup(planOf({ description }).check, "Old dates in your text");
  assert.equal(more.length, 0);
  assert.deepEqual([item.find, item.note], [["2026", "13 June"], "3 mentions"]);
  for (const part of ["Gala 2026", "13 June at 7", "See you in 2026!"]) assert.ok(item.value.includes(part), part);
  const check = { items: [item] };
  assert.equal(openItems(syncCheck(check, { description: description.replace("13 June", "12 June") })).length, 1);
  assert.equal(openItems(syncCheck(check, { description: description.replace("13 June", "12 June").replaceAll("2026", "2027") })).length, 0);
});

test("an old year or a leftover (copy) in the event's name is listed", () => {
  const named = (name, options) => planReuse({ event: { ...event, summary: "" }, metadata: {} }, { id: NEW, name, ...options }).check.items.filter((item) => item.path[0] === "name").map((item) => item.find);
  assert.deepEqual(named("Summer Gala 2026", { date: "" }), [["2026"]]);
  assert.deepEqual(named("Summer Gala 2027", { date: "2027-06-12" }), []);
  assert.deepEqual(named("Summer Gala (copy)", { date: "" }), [["(copy)"]]);
});

test("a long text full of links makes a small checklist", () => {
  const links = Array.from({ length: 60 }, (_, i) => `<a href="https://x.example/${i}">${"word ".repeat(150)}</a>`).join("");
  const { check } = planOf({ guests: [{ id: "g1", name: "Ana", bio: links }], description: `https://x.example/${"a".repeat(5000)}` });
  assert.equal(inGroup(check, "Links").length, 61);
  assert.ok(JSON.stringify(check).length < 40_000);
});

test("the list opens with dates, then prices, links, text and what was kept", () => {
  const groups = [...new Set(plan({ date: "" }).check.items.map((item) => item.group))];
  assert.deepEqual(groups, ["Needs your answer", "Dates", "Prices", "Links", "Old dates in your text", "Kept from last time"]);
});

test("people, codes and sponsors kept from last time are listed", () => {
  assert.deepEqual(inGroup(plan({ date: "2027-06-12" }).check, "Kept from last time").map((k) => [k.label, k.value]), [
    ["Guests", "1 person"], ["Access codes", "2 codes"], ["Sponsors: Gold", "1 sponsor"],
  ]);
  const { check } = planOf({
    speakerIds: ["a", "b"], tickets: [{ id: "t1", name: "Standard", price: 0, discountIds: ["d1"] }, { id: "t2", name: "Late", discountIds: [] }],
    access: { password: true, passwordValue: "letmein" },
  });
  assert.deepEqual(inGroup(check, "Kept from last time").map((k) => [k.label, k.value, k.section]), [
    ["Speakers", "2 speakers", "speakers"], ["Tickets: Standard", "1 discount code", "tickets"], ["Event password", "Same as last time", "visibility"],
  ]);
  assert.deepEqual(planOf({ access: { password: false, passwordValue: "letmein" } }).check.items, []);
});

test("a shared ticket type is listed when its own sales window doesn't reach the new event", () => {
  const listed = (config, options) => {
    const { check } = planOf({ tickets: [{ id: "t1", name: "Standard", price: 0, ticketTypeId: "ty" }] }, { ticketTypes: [{ id: "ty", name: "Adult", config }], ...options });
    return inGroup(check, "Dates").map((item) => [item.label, item.value, item.note, item.section, item.mark]);
  };
  const window = (startAt, endAt) => ({ sales: { mode: "window", startAt, endAt } });
  assert.deepEqual(listed(window("2026-03-01T09:00", "2026-06-12T23:00")), [[
    "Tickets: Standard (sales window)", "Mar 1, 2026, 09:00 to Jun 12, 2026, 23:00",
    "Set on the ticket type Adult, which other events may use. These sales have ended.", "tickets", "carried",
  ]]);
  assert.equal(listed(window("", "2027-05-01T09:00")).length, 1);
  assert.equal(listed(window("2027-07-01T09:00", "")).length, 1);
  assert.equal(listed({ visibility: "scheduled", onSaleAt: "2027-07-01T09:00" }).length, 1);
  assert.equal(listed(window("2027-01-01T09:00", "2027-06-12T18:00")).length, 0);
  assert.equal(listed(window("2027-01-01T09:00", "2027-06-12T18:00"), { date: "" }).length, 1);
  assert.equal(listed({ sales: { mode: "always", startAt: "2026-03-01T09:00", endAt: "2026-06-12T23:00" }, visibility: "public", onSaleAt: "2026-01-01T09:00" }).length, 0);
});

test("every listed path points at the copied value, and editing it closes the item", () => {
  const { metadata: next, check } = plan({ date: "2027-06-12" });
  const copy = { ...event, date: "2027-06-12", ...next };
  for (const item of check.items) {
    const value = readPath(copy, item.path);
    if (item.find) for (const part of item.find) assert.ok(value.includes(part), item.label);
    else assert.deepEqual(value, item.was, item.label);
  }
  assert.equal(syncCheck(check, copy), check);
  const edited = { ...copy, tickets: copy.tickets.map((t) => (t.id === "t1" ? { ...t, price: 30 } : t)) };
  assert.equal(openItems(syncCheck(check, edited)).length, openItems(check).length - 1);
});

test("the name rolls forward with the year", () => {
  assert.equal(nextName("Summer Gala 2026", "2026-06-13", "2027-06-12"), "Summer Gala 2027");
  assert.equal(nextName("Summer Gala", "2026-06-13", "2027-06-12"), "Summer Gala");
  assert.equal(nextName("Summer Gala 2026", "2026-06-13", ""), "Summer Gala 2026");
});

test("a duplicate without a new date is marked as a copy, once", () => {
  assert.equal(nextName("Summer Gala", "2026-06-13", "", { copy: true }), "Summer Gala (copy)");
  assert.equal(nextName("Summer Gala (copy)", "2026-06-13", "", { copy: true }), "Summer Gala (copy)");
  assert.equal(nextName("Summer Gala 2026", "2026-06-13", "2027-06-12", { copy: true }), "Summer Gala 2027");
});

test("an event with nothing stored still makes a plan", () => {
  const { metadata: next, check } = planReuse({ event: { id: "x", name: "Talk", date: "" }, metadata: null }, { date: "2027-01-05" });
  assert.deepEqual(next, {});
  assert.deepEqual(check.items, []);
});

const editor = (file) => readFile(new URL(`../../../components/internal/${file}`, import.meta.url), "utf8");

test("every place opens a section that is in the event editor's menu", async () => {
  const source = await editor("screens/events/event_sections.js");
  const menu = new Set([...source.slice(source.indexOf("export const NAV_GROUPS"), source.indexOf("export const SECTIONS")).matchAll(/\bkey: "(\w+)"/g)].map((m) => m[1]));
  for (const [key, [, section]] of Object.entries(PLACES)) assert.ok(section === null || menu.has(section), `${key} → ${section}`);
});

test("every setting the event editor saves has a plain name", async () => {
  const folder = new URL("../../../components/internal/screens/", import.meta.url);
  const files = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".jsx"));
  const sources = await Promise.all(files.map((name) => readFile(new URL(name.replaceAll("\\", "/"), folder), "utf8")));
  const keys = new Set(sources.flatMap((source) => [...source.matchAll(/useEventConfig\(\s*event,\s*"(\w+)"|(?:metaKey|configKey)="(\w+)"/g)].map((m) => m[1] || m[2])));
  assert.ok(keys.size > 40);
  assert.deepEqual([...keys].filter((key) => !PLACES[key]), []);
  assert.deepEqual(placeOf("someNewSetting"), ["Some new setting", null]);
});
