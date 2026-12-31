import { SUITE_ORIGIN } from "@/lib/desktop/config";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// The address Square and PayPal know this app by. They only send owners back to it, and Square signs its notices with it, so
// it's the registered one rather than whichever deployment took the request.
export function payUrl(request, path) {
  const origin = process.env.NODE_ENV === "production" ? SUITE_ORIGIN : new URL(request.url).origin;
  return `${origin}${BASE}/api/pay/${path}`;
}
