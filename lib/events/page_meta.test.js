import assert from "node:assert/strict";
import test from "node:test";

import { eventMetadata, eventStructuredData, isIndexable } from "./page_meta.js";

const event = { id: "e1", name: "Lantern Night", summary: "Bring a coat.", visibility: "Public", status: "Published", type: "In-person", date: "2026-03-08", venue: "Pier 4", coverUrl: "https://cdn.x/c.jpg", access: { indexing: true } };
const row = { event_date: "2026-03-08", event_time: "19:00", timezone: "America/New_York", metadata: { endTime: "22:00" } };

test("the organizer's own title and description are used", () => {
  const meta = eventMetadata({ ...event, seo: { title: "Lanterns 2026", description: "One night only" } });
  assert.equal(meta.title, "Lanterns 2026");
  assert.equal(meta.openGraph.description, "One night only");
  assert.equal(meta.openGraph.images[0].url, "https://cdn.x/c.jpg");
  assert.match(meta.alternates.canonical, /\/e\/e1$/);
  assert.equal(eventMetadata(event).title, "Lantern Night");
});

test("search engines are kept out when they should be", () => {
  assert.equal(eventMetadata(event).robots.index, true);
  for (const over of [{ access: { indexing: false } }, { visibility: "Unlisted" }, { visibility: "Private" }, { locked: "password" }]) {
    assert.equal(eventMetadata({ ...event, ...over }).robots.index, false, JSON.stringify(over));
    assert.equal(isIndexable({ ...event, ...over }), false);
  }
  assert.equal(eventMetadata(null).robots.index, false);
});

test("a locked page gives nothing away", () => {
  assert.equal(JSON.stringify(eventMetadata({ id: "e1", locked: "private", name: "" })).includes("Lantern"), false);
});

test("structured data carries real instants, across a clock change", () => {
  const data = eventStructuredData({ ...event, endTime: "22:00" }, row);
  assert.equal(data.startDate, "2026-03-08T23:00:00.000Z");
  assert.equal(data.endDate, "2026-03-09T02:00:00.000Z");
  assert.equal(eventStructuredData({ ...event, visibility: "Unlisted" }, row), null);
});
