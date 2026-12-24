import { NextResponse } from "next/server";

import { ownBaseUrl, ownReturnUrl } from "@/lib/net/return_url";
import { renameOrder, startTransfer, transferOptions } from "@/lib/orders/transfers";
import { getSessionMember } from "@/lib/portal/session";
import { UUID_RE } from "@/lib/sourcing/server";

const refuse = (error, status) => NextResponse.json({ error }, { status });

// What the signed-in buyer may do with one of their orders.
export async function GET(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const orderId = new URL(request.url).searchParams.get("orderId") || "";
  if (!UUID_RE.test(orderId)) return refuse("Missing order.", 400);
  try {
    const options = await transferOptions(member.email, orderId);
    return options ? NextResponse.json(options) : refuse("Order not found.", 404);
  } catch (e) {
    console.error("[portal.transfer.options]", e);
    return refuse("Couldn't load this order. Please try again.", 503);
  }
}

// { orderId, action: "transfer", toName, toEmail, returnUrl } or { orderId, action: "rename", name }.
export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const body = await request.json().catch(() => ({}));
  if (!UUID_RE.test(String(body.orderId || ""))) return refuse("Missing order.", 400);
  try {
    if (body.action === "rename") {
      const res = await renameOrder({ member, orderId: body.orderId, name: body.name });
      return res.error ? refuse(res.error, res.status) : NextResponse.json(res);
    }
    const returnUrl = ownReturnUrl(request, body.returnUrl)?.split("#")[0];
    if (!returnUrl) return refuse("Missing return URL.", 400);
    const res = await startTransfer({ member, orderId: body.orderId, toName: body.toName, toEmail: body.toEmail, base: ownBaseUrl(request), returnUrl });
    return res.error ? refuse(res.error, res.status) : NextResponse.json(res);
  } catch (e) {
    console.error("[portal.transfer]", e);
    return refuse("Something went wrong. Check the order before trying again.", 500);
  }
}
