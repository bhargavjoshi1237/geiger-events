// Asks the server to confirm a Stripe payment and book its tickets. `pay` names the Stripe account that holds the
// session: demo sandbox or the organiser's own. Never throws; an answer that couldn't be read says to check again.
export async function verifyPayment(sessionId, payChannel) {
  const query = new URLSearchParams({ session_id: sessionId });
  if (payChannel) query.set("pay", payChannel);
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
