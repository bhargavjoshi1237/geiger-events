// While a payment may still go through, the address is the one Stripe returns to. A reload, a crash or the Back button then
// checks that payment (see use_page_data.js) instead of letting the buyer pay a second time.
let before = null;

export const paymentInAddress = () => new URLSearchParams(window.location.search).has("session_id");

export function keepPaymentInAddress({ returnUrl }) {
  if (!paymentInAddress()) before = window.location.href;
  window.history.replaceState({}, "", returnUrl);
}

export function dropPaymentFromAddress() {
  if (before && paymentInAddress()) window.history.replaceState({}, "", before);
  before = null;
}
