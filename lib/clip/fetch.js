import { safeFetch } from "../workspace/net/safe_fetch.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export const MAX_PAGE_BYTES = 4 * 1024 * 1024;
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

// Throws FetchRefused for private hosts, slow sites and bodies over `maxBytes`.
export function fetchUpstream(url, { referer, maxBytes }) {
  return safeFetch(url, {
    allowHttp: true,
    maxBytes,
    timeoutMs: 12000,
    redirects: 5,
    headers: {
      "user-agent": UA,
      accept: "*/*",
      "accept-language": "en-US,en;q=0.9",
      ...(referer ? { referer } : {}),
    },
  });
}
