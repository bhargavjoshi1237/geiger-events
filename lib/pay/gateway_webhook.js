import { after } from "next/server";
import { formatMoney } from "@geiger/pay";

import { fulfillPayment } from "@/lib/checkout/fulfill";
import { notifyRefundFailed } from "@/lib/notifications/server";
import { recordGatewayDispute, recordGatewayRefund } from "@/lib/orders/gateway_events";
import { pay } from "@/lib/pay/server";
import { payUrl } from "@/lib/pay/urls";

// The route that Square's or PayPal's notices arrive at. Money on hold is booked and charged here too, for buyers who close
// the page right after paying.
export function gatewayWebhook(provider) {
  const settle = (payment) => fulfillPayment(provider, payment.id, { source: "webhook", defer: after });
  return (request) => {
    const { label, webhooks } = pay.gateway(provider);
    const handler = webhooks.handler({
      url: payUrl(request, `webhook/${provider}`),
      onPaymentHeld: settle,
      // Its tickets may have been booked already, e.g. when PayPal turned a charge down after checking it.
      onPaymentReleased: settle,
      onRefunded: (payment, { event }) => recordGatewayRefund(payment, { refund: event.refund, provider: label }),
      onDisputed: (payment) => recordGatewayDispute(payment, { provider: label }),
      onRefundFailed: ({ currency, metadata }, { refund }) =>
        notifyRefundFailed({
          eventId: metadata?.eventId,
          buyerName: metadata?.name || "",
          refundId: refund.id,
          provider: label,
          amount: refund.amount ? formatMoney(refund.amount, currency) : "",
        }),
    });
    return handler(request);
  };
}
