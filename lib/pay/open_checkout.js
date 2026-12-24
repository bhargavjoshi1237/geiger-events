import { pay } from "@/lib/pay/server";
import { getDemoStripe } from "@/lib/stripe/server";

// One Stripe page for anything that isn't a ticket order: a membership, a missed payment, a transfer fee.
// `items` is [{ name, description?, amount, quantity, interval? }] in the currency's smallest unit; `channel` comes from saleChannel().
export async function openCheckout({ channel, projectId, reference, items, currency, successUrl, cancelUrl, email, description, metadata, mode = "payment" }) {
  if (channel.kind === "demo") {
    const session = await getDemoStripe().checkout.sessions.create({
      mode: "payment",
      ...(email ? { customer_email: email } : {}),
      line_items: items.map((i) => ({ price_data: { currency, product_data: { name: i.name }, unit_amount: i.amount }, quantity: i.quantity || 1 })),
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { ...metadata, paymentMode: "demo" },
    });
    return session.url;
  }
  const result = await pay.checkout.create({
    organizationId: channel.organizationId,
    projectId,
    reference,
    mode,
    lineItems: items,
    currency,
    successUrl,
    cancelUrl,
    customerEmail: email,
    description,
    metadata,
  });
  return result.url;
}
