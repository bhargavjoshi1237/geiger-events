// Asks the server to confirm a Stripe payment and book its tickets. `pay` names the Stripe account that holds the
// session: demo sandbox or the organiser's own. Never throws; an answer that couldn't be read says to check again.
// An unpaid session is closed for good, unless `keepOpen` says the buyer is still in the form and may press Pay again.
export async function verifyPayment(sessionId, payChannel, { keepOpen = false } = {}) {
  const query = new URLSearchParams({ session_id: sessionId });
  if (payChannel) query.set("pay", payChannel);
  if (keepOpen) query.set("keep", "1");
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
