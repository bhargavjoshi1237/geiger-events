import { isGateway } from "../../../../../../lib/pay/gateway_names.js";

// The page's side of a Square or PayPal payment.
const ENDPOINT = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout`;

// Sends what the provider's form returned, which puts the money on hold. Resolves to { ok } or { error: { message, declined } };
// throws when no answer came back, as the money may have moved.
export async function submitPayment({ sessionId, pay }, { token, method, buyer }) {
  const res = await fetch(`${ENDPOINT}/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paymentId: sessionId, pay, token, method, buyer }),
  });
  return res.json();
}

// The payment a buyer left this page to approve, to show again. Null when there is nothing left to approve, so what became of
// it is up to the server.
export async function returningPayment(params) {
  const pay = params.get("pay");
  const sessionId = params.get("session_id");
  if (!isGateway(pay) || !sessionId) return null;
  try {
    // PayPal's own page says who paid when they approved, and nothing when they cancelled.
    if (pay === "paypal" && params.get("PayerID") && params.get("token")) {
      await submitPayment({ sessionId, pay }, { token: params.get("token") });
      return null;
    }
    const res = await fetch(`${ENDPOINT}/resume?${new URLSearchParams({ session_id: sessionId, pay })}`);
    return (await res.json()).payment || null;
  } catch {
    return null;
  }
}
