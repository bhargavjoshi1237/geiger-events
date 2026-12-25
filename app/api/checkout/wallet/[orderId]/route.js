import { NextResponse } from "next/server";

import { callerKey, underLimit } from "@/lib/net/public_limit";
import { appleWalletFile, googleWalletUrl, walletsConnected } from "@/lib/passes/wallet/server";
import { getOrderPublic } from "@/lib/portal/reads";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const plain = (text, status) => new NextResponse(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

// GET ?for=apple|google: the order's ticket for that wallet. Without `for`, which wallets are connected.
// The order id is the only key, as for the ticket's QR image: whoever has it already has the ticket.
export async function GET(request, { params }) {
  const { orderId } = await params;
  const wallet = new URL(request.url).searchParams.get("for");
  if (!wallet) {
    const connected = walletsConnected();
    // A saved pass can't refresh its code, so events with refreshing codes offer none.
    const order = (connected.apple || connected.google) && UUID_RE.test(orderId || "") ? await getOrderPublic(orderId) : null;
    return NextResponse.json(order?.liveCode ? { apple: false, google: false } : connected);
  }
  if (!UUID_RE.test(orderId || "") || !["apple", "google"].includes(wallet)) return plain("This ticket link isn't valid.", 404);
  if (!walletsConnected()[wallet]) return plain("This wallet isn't connected yet. Your emailed ticket works at the door.", 404);
  try {
    if (!(await underLimit(adminClient(), `wallet:${callerKey(request)}`, 30, 60))) return plain("Too many tries. Please wait a minute.", 429);
    const order = await getOrderPublic(orderId);
    if (!order) return plain("This ticket link isn't valid.", 404);
    if (order.status !== "confirmed") return plain("This order was cancelled or refunded, so it has no ticket.", 409);
    if (order.liveCode) return plain("This event's ticket codes refresh, so they only show in your account.", 409);
    if (wallet === "google") return NextResponse.redirect(googleWalletUrl(order), { status: 302, headers: { "Cache-Control": "no-store" } });
    return new NextResponse(await appleWalletFile(order), {
      headers: { "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": `attachment; filename="ticket-${order.orderCode}.pkpass"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("[checkout.wallet]", e);
    return plain("We couldn't make your wallet ticket. Your emailed ticket works at the door.", 503);
  }
}
