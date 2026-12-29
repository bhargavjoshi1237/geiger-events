import test from "node:test";
import assert from "node:assert/strict";

import { readEvents } from "./stream.js";

test("events are read whole however the bytes are split", async () => {
  const bytes = new TextEncoder().encode(': waiting\n\ndata: {"type":"text","text":"Café £5"}\n\ndata: {"type":"done"}\n\n');
  for (const size of [1, 7, 1000]) {
    const body = new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    });
    const events = [];
    for await (const event of readEvents(body)) events.push(event);
    assert.deepEqual(events, [{ type: "text", text: "Café £5" }, { type: "done" }]);
  }
});
