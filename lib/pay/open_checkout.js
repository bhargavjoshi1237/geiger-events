import { pay } from "@/lib/pay/server";
import { getDemoStripe } from "@/lib/stripe/server";

// One Stripe page for anything that isn't a ticket order: a membership, a missed payment, a transfer fee, a sponsorship.
// `items` is [{ name, description?, amount, quantity, interval? }] in the currency's smallest unit; `channel` comes from saleChannel().
// `expiresAt` closes the page at that time; Stripe wants at least 30 minutes, and keeps it open for a day without it.
export async function openCheckout({ channel, projectId, reference, items, currency, successUrl, cancelUrl, email, description, metadata, mode = "payment", expiresAt = null }) {
  if (channel.kind === "demo") {
    const session = await getDemoStripe().checkout.sessions.create({
      mode: "payment",
      ...(email ? { customer_email: email } : {}),
      line_items: items.map((i) => ({ price_data: { currency, product_data: { name: i.name }, unit_amount: i.amount }, quantity: i.quantity || 1 })),
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { ...metadata, paymentMode: "demo" },
      ...(expiresAt ? { expires_at: Math.floor(new Date(expiresAt).getTime() / 1000) } : {}),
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
    ...(expiresAt ? { expiresAt } : {}),
  });
  return result.url;
}
