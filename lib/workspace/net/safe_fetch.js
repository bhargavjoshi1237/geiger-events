import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";
import zlib from "node:zlib";

import { checkWebhookUrl, isPrivateAddress } from "../../api_webhooks/url.js";

// Fetches a public web address for the app (document images, webhook steps, pages to read): no private hosts, the usual web ports unless a webhook says otherwise, size and time caps.
export class FetchRefused extends Error {}

const PORTS = new Set(["", "80", "443"]);
const HEADERS = { accept: "*/*", "accept-encoding": "gzip, br", "user-agent": "node" };

// What the address itself says. Where a name leads is checked while connecting.
function guard(url, { allowHttp, anyPort }) {
  const plain = allowHttp && /^http:/i.test(url);
  const checked = checkWebhookUrl(plain ? url.replace(/^http:/i, "https:") : url);
  if (!checked.ok) throw new FetchRefused(checked.error.replace("Webhook URLs", "Addresses").replace("receive events", "be fetched"));
  const target = new URL(plain ? checked.value.replace(/^https:/, "http:") : checked.value);
  if (!anyPort && !PORTS.has(target.port)) throw new FetchRefused("Addresses must use the standard web ports, 80 or 443.");
  return target;
}

// The connection uses exactly the answers checked here, so a name can't lead somewhere else a moment later.
function publicLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (error, answers) => {
    if (error) return done(new FetchRefused(`Couldn't find ${host} (${error.code}).`));
    if (!answers.length || answers.some((answer) => isPrivateAddress(answer.address))) return done(new FetchRefused(`${host} points at a private network.`));
    return options.all ? done(null, answers) : done(null, answers[0].address, answers[0].family);
  });
}

// A connection of its own every time: a shared one could have been opened without the check above.
function send(target, { method, headers, body, signal }) {
  const { request } = target.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    request(target, { method, headers, signal, agent: false, lookup: publicLookup }, resolve).on("error", reject).end(body);
  });
}

// An answer that ends a little early is still read, as browsers do.
const { Z_SYNC_FLUSH, BROTLI_OPERATION_FLUSH } = zlib.constants;
const gunzip = () => zlib.createGunzip({ flush: Z_SYNC_FLUSH, finishFlush: Z_SYNC_FLUSH });
const DECODERS = {
  gzip: gunzip,
  "x-gzip": gunzip,
  deflate: () => zlib.createInflate({ flush: Z_SYNC_FLUSH, finishFlush: Z_SYNC_FLUSH }),
  br: () => zlib.createBrotliDecompress({ flush: BROTLI_OPERATION_FLUSH, finishFlush: BROTLI_OPERATION_FLUSH }),
};

function decoded(response) {
  const encodings = (response.headers["content-encoding"] ?? "").toLowerCase().split(",").map((name) => name.trim()).filter((name) => name && name !== "identity");
  if (!encodings.length) return response;
  if (encodings.length > 3 || encodings.some((name) => !Object.hasOwn(DECODERS, name))) throw new FetchRefused("The answer is packed in a way we can't read.");
  // A failure reaches the last stream, which is the one being read.
  return pipeline([response, ...encodings.reverse().map((name) => DECODERS[name]())], () => {});
}

async function readCapped(response, maxBytes, truncate) {
  const tooLarge = () => new FetchRefused(`The response is larger than ${Math.round(maxBytes / 1024)} KB.`);
  if (Number(response.headers["content-length"] ?? 0) > maxBytes && !truncate) throw tooLarge();
  const chunks = [];
  let room = maxBytes;
  for await (const chunk of decoded(response)) {
    if (chunk.length > room && !truncate) throw tooLarge();
    chunks.push(chunk.subarray(0, room));
    room -= chunks.at(-1).length;
    if (chunk.length > chunks.at(-1).length) break;
  }
  return new Uint8Array(Buffer.concat(chunks));
}

// GET follows up to 3 redirects, re-checking each hop; other methods never follow redirects. `timeoutMs` covers each hop up to its last byte.
// `allowHttp` also accepts http pages; `anyPort` is for addresses an organiser runs themselves; `truncate` keeps the first `maxBytes` of a longer body instead of refusing it.
export async function safeFetch(
  url,
  { method = "GET", headers = {}, body, maxBytes = 1024 * 1024, timeoutMs = 8000, redirects = 3, allowHttp = false, anyPort = false, truncate = false } = {},
) {
  const sent = { ...HEADERS, ...Object.fromEntries(new Headers(headers)) };
  let target = guard(url, { allowHttp, anyPort });
  for (let hop = 0; ; hop += 1) {
    const signal = AbortSignal.timeout(timeoutMs);
    let response;
    try {
      response = await send(target, { method, headers: sent, body, signal });
      const { statusCode: status, headers: got } = response;
      if (status < 300 || status >= 400 || !got.location) {
        const bytes = await readCapped(response, maxBytes, truncate);
        return { status, ok: status >= 200 && status < 300, contentType: (got["content-type"] ?? "").toLowerCase(), url: target.href, bytes };
      }
      if (method !== "GET" || hop >= redirects) throw new FetchRefused(`Redirected (HTTP ${status}).`);
      target = guard(new URL(got.location, target).href, { allowHttp, anyPort });
    } catch (error) {
      if (error instanceof FetchRefused) throw error;
      if (signal.aborted) throw new FetchRefused(`No answer within ${timeoutMs / 1000} seconds.`);
      throw new FetchRefused(`${response ? "The answer broke off" : "Couldn't connect"}: ${error?.code || error?.message || "network error"}.`);
    } finally {
      response?.destroy();
    }
  }
}
