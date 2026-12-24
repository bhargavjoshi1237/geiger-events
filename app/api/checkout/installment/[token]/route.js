import { NextResponse } from "next/server";

import { ownBaseUrl } from "@/lib/net/return_url";
import { payInstallment } from "@/lib/orders/plans";
import { escapeHtml as esc } from "@/lib/sourcing/email";
import { UUID_RE } from "@/lib/sourcing/server";

const page = (message, status = 200) =>
  new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>Payment</title></head><body style="margin:0;display:grid;min-height:100vh;place-items:center;font-family:system-ui,sans-serif"><p style="max-width:26rem;padding:24px;text-align:center;line-height:1.5">${esc(message)}</p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

// The "pay this now" link in a payment plan's email; the token in it is the only key.
export async function GET(request, { params }) {
  const { token } = await params;
  if (!UUID_RE.test(token || "")) return page("This payment link isn't valid.", 404);
  if (request.nextUrl.searchParams.has("paid")) return page("Thank you. Your payment went through and your order is up to date in a minute or two.");
  try {
    const result = await payInstallment(token, ownBaseUrl(request));
    return result.url ? NextResponse.redirect(result.url, 303) : page(result.error, result.status);
  } catch (e) {
    console.error("[checkout.installment]", e);
    return page("We couldn't open this payment. Please try again in a minute.", 502);
  }
}
