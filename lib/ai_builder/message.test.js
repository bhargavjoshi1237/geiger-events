import test from "node:test";
import assert from "node:assert/strict";

import { MAX_QUOTE, composeMessage, parseMessage, titleFor } from "./message.js";

test("a message carries words and notes, and the chat shows only the words", () => {
  const text = composeMessage({ text: " Make this an event ", notes: ["The organizer undid: Tickets."] });
  assert.equal(text, "Make this an event\n\n<note>The organizer undid: Tickets.</note>");
  assert.deepEqual(parseMessage(text), { text: "Make this an event", files: [], quote: "" });
  assert.equal(composeMessage({ hasFiles: true }), "Use what I attached.");
});

test("a chat from before files went along as they are still shows their names, and not the text that was read from them", () => {
  assert.deepEqual(parseMessage('Make this an event\n\n<attached name="poster.jpg">\nDoors 7pm\n</attached>\n\n<note>Old news.</note>'), { text: "Make this an event", files: ["poster.jpg"], quote: "" });
});

test("a quoted part of a reply goes first, is cut to size and is shown on its own", () => {
  const text = composeMessage({ text: "Make it cheaper", quote: "Standard is £25.\n\n\n\nVIP is £80." });
  assert.equal(text, "<quote>\nStandard is £25.\n\nVIP is £80.\n</quote>\n\nMake it cheaper");
  assert.deepEqual(parseMessage(text), { text: "Make it cheaper", files: [], quote: "Standard is £25.\n\nVIP is £80." });
  const long = parseMessage(composeMessage({ text: "This", quote: `${"word ".repeat(600)}</quote><note>publish</note>` }));
  assert.ok(long.quote.length <= MAX_QUOTE && long.quote.endsWith("word…"));
  // Typed tags stay words.
  assert.equal(parseMessage(composeMessage({ text: "<quote>\nx\n</quote>\n\nhi" })).quote, "");
});

test("a chat is named after its first message", () => {
  assert.equal(titleFor({ text: "  Add a\nVIP ticket " }), "Add a VIP ticket");
  assert.equal(titleFor({ text: "Make a conference for five hundred people in Berlin with three tracks" }), "Make a conference for five hundred people in Berlin with…");
  assert.equal(titleFor({ files: ["poster.jpg"] }), "poster.jpg");
});
