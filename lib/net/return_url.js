import { SUITE_ORIGIN } from "../desktop/config.js";

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "geiger.studio";

// True for the suite, its subdomains and the deployment that took the request; any http(s) site while developing.
function isOwnUrl(request, url) {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
  if (process.env.NODE_ENV !== "production") return true;
  if (url.origin === SUITE_ORIGIN || url.origin === new URL(request.url).origin) return true;
  return url.protocol === "https:" && !url.port && (url.hostname === ROOT_DOMAIN || url.hostname.endsWith(`.${ROOT_DOMAIN}`));
}

// The page a visitor should come back to, or null when it isn't one of ours.
export function ownReturnUrl(request, value) {
  try {
    const url = new URL(String(value));
    return isOwnUrl(request, url) ? url.toString() : null;
  } catch {
    return null;
  }
}

// Origin + base path for links in emails: the site the caller is on when it's ours, else this deployment.
export function ownBaseUrl(request) {
  const caller = ownReturnUrl(request, request.headers.get("origin"));
  const origin = new URL(caller || request.url).origin;
  return `${origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}`;
}
