import { isGateway } from "@/lib/pay/gateway_names";
import { pay } from "@/lib/pay/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TROUBLE = "We couldn't finish this payment just now. Please wait a moment before trying again.";

const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const refuse = (status, message, extra = {}) => Response.json({ error: { message, declined: false, ...extra } }, { status });

// Puts the buyer's money on hold with what Square's or PayPal's form returned; /api/checkout/verify then books and charges it.
// The payment id is the bearer secret, as it is there.
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { paymentId, pay: name, buyer } = body;
  const token = text(body.token, 4000);
  if (!isGateway(name) || !UUID.test(paymentId ?? "") || !token) return refuse(400, "Invalid request.");

  try {
    await pay.gateway(name).payments.confirm({
      paymentId,
      token,
      method: text(body.method, 40) || null,
      buyer: { name: text(buyer?.name, 200), email: text(buyer?.email, 320) },
    });
    return Response.json({ ok: true });
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (error?.declined) return refuse(402, error.message, { declined: true, ...(error.code && name === "paypal" ? { code: error.code } : {}) });
    console.error("[checkout.confirm]", name, paymentId, error?.code, error?.message);
    return status < 500 ? refuse(status, error.message) : refuse(502, TROUBLE);
  }
}
