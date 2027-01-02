import { NextResponse } from "next/server";

import { callerKey, underLimit } from "@/lib/net/public_limit";
import { invoiceNumber, invoicePage } from "@/lib/orders/invoice";
import { invoiceByToken } from "@/lib/orders/invoices";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const plain = (text, status) => new NextResponse(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

// An invoice, opened by the link in the buyer's email or account; the token in it is the only key.
export async function GET(request, { params }) {
  const { token } = await params;
  if (!UUID_RE.test(token || "")) return plain("This invoice link isn't valid.", 404);
  try {
    if (!(await underLimit(adminClient(), `invoice:${callerKey(request)}`, 60, 60))) return plain("Too many tries. Please wait a minute.", 429);
    const found = await invoiceByToken(token);
    if (!found) return plain("This invoice link isn't valid.", 404);
    const html = invoicePage(found.invoice.document, { number: invoiceNumber(found.invoice), reference: found.reference, issuedAt: found.invoice.issued_at, refunded: found.refunded });
    return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) {
    console.error("[orders.invoice]", e);
    return plain("We couldn't open this invoice. Please try again in a minute.", 503);
  }
}
