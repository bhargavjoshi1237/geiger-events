import Stripe from "stripe";

let cached = null;
let cachedDemo = null;

const TEST_KEY = /^(sk|rk)_test_/;

export function stripeSecretKey() {
  return (
    process.env.GEIGER_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || ""
  );
}

export function isStripeConfigured() {
  return Boolean(stripeSecretKey());
}

export function stripeWebhookSecret() {
  return (
    process.env.GEIGER_STRIPE_WEBHOOK_SECRET ||
    process.env.STRIPE_WEBHOOK_SECRET ||
    ""
  );
}

export function getStripe() {
  if (!isStripeConfigured()) return null;
  if (!cached) {
    cached = new Stripe(stripeSecretKey());
  }
  return cached;
}

// Geiger's demo sandbox for demo-mode checkouts; only ever a test key, so demo sales can't take real money.
export function demoSecretKey() {
  const key = process.env.GEIGER_STRIPE_DEMO_SECRET_KEY || stripeSecretKey();
  return TEST_KEY.test(key) ? key : "";
}

export function isDemoConfigured() {
  return Boolean(demoSecretKey());
}

// Needed only when the demo sandbox is a different Stripe account from the main key.
export function demoWebhookSecret() {
  return process.env.GEIGER_STRIPE_DEMO_WEBHOOK_SECRET || "";
}

export function getDemoStripe() {
  const key = demoSecretKey();
  if (!key) return null;
  if (key === stripeSecretKey()) return getStripe();
  if (!cachedDemo) cachedDemo = new Stripe(key);
  return cachedDemo;
}

// The browser key for the Stripe account a sale runs on, or "" when there is none and buyers use Stripe's own page.
export function publishableKey(channel) {
  const demo = channel?.kind === "demo";
  const secret = demo ? demoSecretKey() : stripeSecretKey();
  const shared = !demo || secret === stripeSecretKey();
  const key =
    (demo && process.env.NEXT_PUBLIC_STRIPE_DEMO_PUBLISHABLE_KEY) ||
    (shared && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) ||
    "";
  // A live key can't open a test session, or the other way round.
  return key.startsWith(TEST_KEY.test(secret) ? "pk_test_" : "pk_live_") ? key : "";
}
