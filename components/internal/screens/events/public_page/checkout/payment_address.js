// While a payment may still go through, the address is the one its provider returns to. A reload, a crash or the Back button
// then checks that payment (see use_page_data.js) instead of letting the buyer pay a second time.
let before = null;

// What our return address and PayPal's own page add.
const ADDED = ["session_id", "pay", "token", "PayerID"];

export const paymentInAddress = () => new URLSearchParams(window.location.search).has("session_id");

export function keepPaymentInAddress({ returnUrl }) {
  if (!paymentInAddress()) before = window.location.href;
  window.history.replaceState({}, "", returnUrl);
}

export function dropPaymentFromAddress() {
  if (paymentInAddress()) {
    const url = new URL(before || window.location.href);
    if (!before) for (const name of ADDED) url.searchParams.delete(name);
    window.history.replaceState({}, "", url.href);
  }
  before = null;
}
