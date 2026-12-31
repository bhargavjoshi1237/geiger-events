import { cookies } from "next/headers";

import { CONNECT_COOKIE } from "@/lib/pay/connect_cookie";
import { finishConnect } from "@/lib/pay/gateways";

// Where Square and PayPal send an owner back after they signed in there.
export async function GET(request, { params }) {
  const { provider } = await params;
  const jar = await cookies();
  const back = await finishConnect(request, provider, { state: jar.get(CONNECT_COOKIE)?.value || null });
  jar.delete(CONNECT_COOKIE);
  if (back) return Response.redirect(back, 303);
  return new Response("This link has expired. Go back to Payments & Methods and connect the account again.", { status: 400 });
}
