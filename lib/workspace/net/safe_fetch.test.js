import assert from "node:assert/strict";
import dns from "node:dns";
import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import test, { after, mock } from "node:test";
import zlib from "node:zlib";

import { FetchRefused, safeFetch } from "./safe_fetch.js";

// No outside network: names resolve from this table, and a connection the helper allows is carried to a server on this machine.
const NAMES = { "site.example": ["93.184.216.34"], "other.example": ["93.184.216.35", "2606:2800:220:1::1"], "inside.example": ["10.0.0.5"], "mixed.example": ["93.184.216.34", "127.0.0.1"], "linked.example": ["::ffff:169.254.169.254"] };
let handle = null;
let served = [];
const server = http.createServer((request, response) => {
  served.push(`${request.method} ${request.headers.host.split(":")[0]}${request.url}`);
  handle(request, response);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
after(() => server.closeAllConnections() || server.close());

const connect = http.request;
const carried = (target, options, done) =>
  connect(new URL(target.pathname + target.search, `http://${target.hostname}:${server.address().port}`), {
    ...options,
    lookup: (host, wanted, answer) => options.lookup(host, wanted, (error, found) => (error ? answer(error) : wanted.all ? answer(null, found.map(() => ({ address: "127.0.0.1", family: 4 }))) : answer(null, "127.0.0.1", 4))),
  }, done);
const lookup = mock.method(dns, "lookup", (host, options, done) => {
  const found = NAMES[host];
  return found ? done(null, found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))) : done(Object.assign(new Error("none"), { code: "ENOTFOUND" }));
});
mock.method(http, "request", carried);
const secure = mock.method(https, "request", carried);

const get = (url, options, answer) => {
  served = [];
  handle = answer;
  return safeFetch(url, { allowHttp: true, ...options });
};
const text = (result) => new TextDecoder().decode(result.bytes);
const refused = (promise, pattern) => assert.rejects(promise, (error) => error instanceof FetchRefused && pattern.test(error.message));
const say = (body, headers = {}) => (_request, response) => response.writeHead(200, { "content-type": "text/plain", ...headers }).end(body);

test("a page comes back with its status, type, address and bytes", async () => {
  let seen;
  const result = await get("http://site.example/a?b=1#c", { headers: { "User-Agent": "Test/1" } }, (request, response) => {
    seen = request.headers;
    response.writeHead(404, { "content-type": "Text/HTML; Charset=UTF-8" }).end("gone");
  });
  assert.deepEqual({ ...result, bytes: text(result) }, { status: 404, ok: false, contentType: "text/html; charset=utf-8", url: "http://site.example/a?b=1", bytes: "gone" });
  assert.ok(result.bytes instanceof Uint8Array);
  assert.deepEqual([seen["user-agent"], seen.accept, seen["accept-encoding"]], ["Test/1", "*/*", "gzip, br"]);
});

test("a packed answer is unpacked, and the cap counts what comes out", async () => {
  const packed = { gzip: zlib.gzipSync, br: zlib.brotliCompressSync, deflate: zlib.deflateSync };
  for (const [name, pack] of Object.entries(packed)) assert.equal(text(await get("http://site.example/", {}, say(pack("hello"), { "content-encoding": name }))), "hello");
  assert.equal(text(await get("http://site.example/", {}, say(zlib.brotliCompressSync(zlib.gzipSync("twice")), { "content-encoding": "gzip, br" }))), "twice");
  const large = say(zlib.gzipSync("x".repeat(500_000)), { "content-encoding": "gzip" });
  await refused(get("http://site.example/", { maxBytes: 1000 }, large), /larger than 1 KB/);
  assert.equal((await get("http://site.example/", { maxBytes: 1000, truncate: true }, large)).bytes.byteLength, 1000);
  await refused(get("http://site.example/", {}, say("not packed at all", { "content-encoding": "gzip" })), /broke off/);
  await refused(get("http://site.example/", {}, say("x", { "content-encoding": "zstd" })), /can't read/);
});

test("a long answer is refused or cut", async () => {
  await refused(get("http://site.example/", { maxBytes: 2048 }, say("x".repeat(5000))), /larger than 2 KB/);
  const unsized = (_request, response) => response.write("x".repeat(3000), () => response.end("y".repeat(3000)));
  await refused(get("http://site.example/", { maxBytes: 4000 }, unsized), /larger than/);
  assert.equal(text(await get("http://site.example/", { maxBytes: 3001, truncate: true }, unsized)), `${"x".repeat(3000)}y`);
  assert.equal((await get("http://site.example/", { maxBytes: 6000 }, unsized)).bytes.byteLength, 6000);
});

test("redirects are followed for GET only, and every step is checked", async () => {
  const go = (steps) => (request, response) => (steps[request.url] ? response.writeHead(302, { location: steps[request.url] }).end() : response.end("here"));
  const result = await get("http://site.example/1", {}, go({ "/1": "/2", "/2": "http://other.example/3" }));
  assert.deepEqual([text(result), result.url], ["here", "http://other.example/3"]);
  await refused(get("http://site.example/1", { redirects: 2 }, go({ "/1": "/1" })), /Redirected \(HTTP 302\)/);
  assert.equal(served.length, 3);
  for (const [location, reason] of [["http://inside.example/", /private network/], ["http://127.0.0.1/", /public address/], ["http://site.example:9001/", /standard web ports/], ["file:///etc/passwd", /https/]]) {
    await refused(get("http://site.example/1", {}, go({ "/1": location })), reason);
    assert.deepEqual(served, ["GET site.example/1"]);
  }
  await refused(get("http://site.example/1", { method: "POST", body: "x" }, go({ "/1": "/2" })), /Redirected/);
});

test("the address checked is the address used", async () => {
  for (const host of ["inside.example", "mixed.example", "linked.example"]) await refused(get(`http://${host}/`, {}, say("inside")), /points at a private network/);
  await refused(get("http://nowhere.example/", {}, say("")), /Couldn't find nowhere\.example \(ENOTFOUND\)/);
  assert.deepEqual(served, []);
  // One look-up per connection: there is no second answer a name could change to.
  lookup.mock.resetCalls();
  await get("http://site.example/", {}, say("ok"));
  assert.equal(lookup.mock.callCount(), 1);
});

test("only public web addresses on the usual ports", async () => {
  lookup.mock.resetCalls();
  for (const url of ["http://127.0.0.1/", "http://169.254.169.254/latest", "http://[::1]/", "http://2130706433/", "http://[::ffff:127.0.0.1]/", "http://localhost/", "http://user:pw@site.example/", "file:///etc/passwd", "ftp://site.example/", "nonsense"]) await assert.rejects(get(url, {}, say("inside")), FetchRefused);
  for (const url of ["http://site.example:22/", "http://site.example:8080/", "https://site.example:8443/"]) await refused(get(url, {}, say("inside")), /standard web ports/);
  assert.equal(lookup.mock.callCount(), 0);
  await refused(safeFetch("http://site.example/"), /must use https/);
  for (const url of ["http://site.example:80/", "http://site.example:443/", "https://site.example/"]) assert.equal(text(await get(url, {}, say("fine"))), "fine");
  assert.equal(secure.mock.callCount(), 1);
  // A webhook may listen on any port, but still only at a public address.
  assert.equal(text(await get("https://site.example:8443/", { anyPort: true }, say("fine"))), "fine");
  await refused(get("https://inside.example:8443/", { anyPort: true }, say("inside")), /private network/);
});

test("a slow answer is refused in words, before it starts and halfway through", async () => {
  await refused(get("http://site.example/", { timeoutMs: 100 }, () => {}), /No answer within 0\.1 seconds/);
  await refused(get("http://site.example/", { timeoutMs: 100 }, (_request, response) => response.write("half")), /No answer within 0\.1 seconds/);
  const packed = zlib.gzipSync("x".repeat(100_000));
  await refused(get("http://site.example/", { timeoutMs: 100 }, (_request, response) => response.writeHead(200, { "content-encoding": "gzip" }).write(packed.subarray(0, 60))), /No answer within/);
});

test("a connection that breaks is refused too", async () => {
  await refused(get("http://site.example/", {}, (request) => request.socket.destroy()), /Couldn't connect/);
  await refused(get("http://site.example/", {}, (request, response) => response.writeHead(200, { "content-length": 100 }).write("half", () => request.socket.destroy())), /The answer broke off/);
});

test("a POST carries its body and headers", async () => {
  let seen;
  await get("https://site.example/hook", { method: "POST", body: '{"a":"é"}', headers: { "content-type": "application/json", "Geiger-Signature": "s" } }, async (request, response) => {
    seen = { ...request.headers, body: Buffer.concat(await request.toArray()).toString() };
    response.end();
  });
  assert.deepEqual([seen.body, seen["content-type"], seen["content-length"], seen["geiger-signature"]], ['{"a":"é"}', "application/json", "10", "s"]);
});
