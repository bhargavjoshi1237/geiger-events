import { ownBaseUrl } from "@/lib/net/return_url";
import { emailReceipt, invoiceUrl, issueInvoice } from "@/lib/orders/invoices";
import { staffAction } from "@/lib/orders/staff";

// POST { id, kind }: "receipt" and "invoice" email the buyer; "open" issues the invoice and returns its link.
export function POST(request) {
  return staffAction(request, { table: "event_orders", label: "orders.receipt", capability: "orders" }, async ({ row, body }) => {
    const base = ownBaseUrl(request);
    if (body.kind !== "open") return emailReceipt(row.id, { invoice: body.kind === "invoice", base });
    const issued = await issueInvoice(row.id);
    if (!issued) return { error: "Order not found.", status: 404 };
    return issued.error ? issued : { invoiceUrl: invoiceUrl(base, issued.invoice) };
  });
}
