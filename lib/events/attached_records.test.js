import assert from "node:assert/strict";
import test from "node:test";

import { pickAttached, speakerCard, stayCard } from "./attached_records.js";

test("a speaker's links are made whole, and unsafe ones dropped", () => {
  const card = speakerCard({ id: "1", name: " Ada ", title: "CTO", company: "", website: "ada.dev", linkedin: "javascript:alert(1)", twitter: "@ada" });
  assert.equal(card.name, "Ada");
  assert.equal(card.line, "CTO");
  assert.deepEqual(card.links, [["Website", "https://ada.dev"], ["X", "https://x.com/ada"]]);
});

test("a place to stay shows its rate only when there is one", () => {
  assert.deepEqual(stayCard({ id: "h", name: "Grand", kind: "Hotel", city: "Lyon", rate: "180", link: "http://grand.example/book" }), {
    id: "h", name: "Grand", line: "Hotel · Lyon", rate: 180, nightly: true, link: "http://grand.example/book", notes: "", image: "", full: false,
  });
  assert.equal(stayCard({ name: "Bus", kind: "Transport", rate: 0, link: "data:text/html,x" }).link, "");
});

test("the preview keeps the attached order and leaves out who declined", () => {
  const records = [{ id: "a", name: "A", status: "Confirmed", config: { title: "x" } }, { id: "b", name: "B", status: "Declined" }, { id: "c", name: "C", status: "Invited", coverUrl: "https://i.example/c.png" }];
  assert.deepEqual(pickAttached(records, ["c", "b", "a", "gone"], "speaker").map((s) => s.name), ["C", "A"]);
  assert.equal(pickAttached([{ id: "h", name: "H", status: "Full", config: { ratePerNight: 90, bookingLink: "x.com" } }], ["h"], "housing")[0].full, true);
  assert.deepEqual(pickAttached(null, undefined, "housing"), []);
});
