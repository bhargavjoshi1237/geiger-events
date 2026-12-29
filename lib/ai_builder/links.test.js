import test from "node:test";
import assert from "node:assert/strict";

import { givenLink } from "./links.js";

const given = (url, text) => givenLink(url, [text]);

test("a link the person gave opens however they wrote it", () => {
  for (const [url, text] of [
    ["https://example.com/gala", "Use example.com/gala, thanks"],
    ["https://www.example.com/gala/", "See http://example.com/gala."],
    ["https://en.wikipedia.org/wiki/Glastonbury_(festival)", "(https://en.wikipedia.org/wiki/Glastonbury_(festival))"],
    ["https://example.com/d'angelo", "https://example.com/d'angelo"],
    ["https://example.com/a", "Website:https://example.com/a"],
    ["https://example.com/a", "**https://example.com/a** or `https://example.com/b`"],
    ["https://example.com/b", "https://example.com/a,https://example.com/b"],
    ["https://example.com/a", "https://example.com/a… and more"],
    ["https://example.com/caf%C3%A9", "https://example.com/café"],
    ["https://example.com/a?day=2", "[the page](https://example.com/a?day=2)"],
    ["https://EXAMPLE.com/a", "https://example.com/a#tickets"],
  ]) assert.equal(given(url, text), true, `${url} in ${text}`);
});

test("any other address stays closed", () => {
  for (const [url, text] of [
    ["https://example.com/a?note=secret", "https://example.com/a"],
    ["https://example.com/other", "https://example.com/a"],
    ["https://bit.ly/AbC", "https://bit.ly/abc"],
    ["https://evil.example", "Nothing to open here"],
    ["https://evil.example/https://example.com/a", "https://example.com/a"],
    ["", "https://example.com/a"],
    [undefined, ""],
  ]) assert.equal(given(url, text), false, `${url} in ${text}`);
});
