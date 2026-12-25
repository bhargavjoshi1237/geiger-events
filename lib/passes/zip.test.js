import assert from "node:assert/strict";
import test from "node:test";

import { zipStore } from "./zip.js";

// Reads an archive the way an unzip program does: from the end record to the directory to each file.
function unzip(buffer) {
  const view = new DataView(buffer);
  const end = buffer.byteLength - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, "end record");
  assert.equal(view.getUint16(end + 20, true), 0, "no comment");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  assert.equal(at + view.getUint32(end + 12, true), end, "the directory ends where the end record starts");
  const files = {};
  for (let i = 0; i < count; i += 1) {
    assert.equal(view.getUint32(at, true), 0x02014b50, "directory entry");
    const size = view.getUint32(at + 20, true);
    const nameSize = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameSize));
    assert.equal(view.getUint32(local, true), 0x04034b50, "file header");
    assert.equal(view.getUint32(local + 14, true), view.getUint32(at + 16, true), "same checksum in both places");
    assert.equal(view.getUint16(local + 26, true), nameSize);
    files[name] = new TextDecoder().decode(new Uint8Array(buffer, local + 30 + nameSize + view.getUint16(local + 28, true), size));
    at += 46 + nameSize;
  }
  return files;
}

test("a pass or badge archive opens and holds its files", async () => {
  const data = (text) => new TextEncoder().encode(text);
  const blob = zipStore([{ name: "pass.json", data: data('{"a":1}') }, { name: "en.lproj/é.txt", data: data("héllo") }]);
  assert.deepEqual(unzip(await blob.arrayBuffer()), { "pass.json": '{"a":1}', "en.lproj/é.txt": "héllo" });
});
