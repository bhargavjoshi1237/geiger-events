// Asks the server to confirm a payment and book its tickets. `pay` says who took it: Square, PayPal, or a Stripe account
// (the demo sandbox or the organiser's own). Never throws; an answer that couldn't be read says to check again.
// An unpaid payment is closed for good, unless `keepOpen` says the buyer is still in the form and may press Pay again.
// `instead` is another payment that was open for the same order, closed once this one is paid.
export async function verifyPayment(sessionId, payChannel, { keepOpen = false, instead = null } = {}) {
  const query = new URLSearchParams({ session_id: sessionId });
  if (payChannel) query.set("pay", payChannel);
  if (keepOpen) query.set("keep", "1");
  if (instead) query.set("instead", `${instead.pay}:${instead.sessionId}`);
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/verify?${query}`);
    return await res.json();
  } catch {
    return {
      ok: false,
      retry: true,
      error: "We couldn't reach the server to confirm your payment. Please don't pay again; check again in a minute.",
    };
  }
}
