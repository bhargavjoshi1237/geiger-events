import { paymentView } from "@/lib/checkout/payment_view";
import { isGateway } from "@/lib/pay/gateway_names";
import { pay } from "@/lib/pay/server";

// The payment a buyer left the page to approve, in Cash App for example, so the page they come back to can show it again.
// `payment` is null once it's paid or closed.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("pay");
  if (!isGateway(name) || !params.get("session_id")) return Response.json({ error: "Invalid request." }, { status: 400 });
  try {
    const form = await pay.gateway(name).payments.resume(params.get("session_id"));
    return Response.json({ payment: form ? paymentView(name, form) : null });
  } catch (error) {
    if (error?.code === "not_found") return Response.json({ payment: null });
    console.error("[checkout.resume]", name, error?.message);
    return Response.json({ error: "We couldn't open your payment. Please refresh the page." }, { status: 502 });
  }
}
