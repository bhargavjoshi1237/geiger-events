import { NextResponse } from "next/server";

import { ownReturnUrl } from "@/lib/net/return_url";
import { openSeatChange, quoteSeatChange, seatChangeOptions, seatChangeStatus, startSeatChange } from "@/lib/orders/seat_changes";
import { getSessionMember } from "@/lib/portal/session";
import { UUID_RE } from "@/lib/sourcing/server";

const refuse = (error, status) => NextResponse.json({ error }, { status });

// The seats on one of the signed-in buyer's orders, and whether they may change them; with `change`, how that paid change is getting on.
export async function GET(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const params = new URL(request.url).searchParams;
  const orderId = params.get("orderId") || "";
  const changeId = params.get("change") || "";
  if (!UUID_RE.test(orderId) || (changeId && !UUID_RE.test(changeId))) return refuse("Missing order.", 400);
  try {
    const options = changeId ? await seatChangeStatus(member.email, orderId, changeId) : await seatChangeOptions(member.email, orderId);
    return options ? NextResponse.json(options) : refuse("Order not found.", 404);
  } catch (e) {
    console.error("[portal.seats.options]", e);
    return refuse("Couldn't load your seats. Please try again.", 503);
  }
}

// { orderId } with action "open", then { orderId, assignmentIds, seatToken, seatTickets } with action "quote", or "change" with shownAmount and returnUrl.
export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const body = (await request.json().catch(() => null)) || {};
  const { orderId, assignmentIds, seatToken, seatTickets, shownAmount } = body;
  if (!UUID_RE.test(String(orderId || ""))) return refuse("Missing order.", 400);
  if (body.action !== "open" && (typeof seatToken !== "string" || !seatToken)) return refuse("Pick your new seats first.", 400);
  const input = { member, orderId, assignmentIds, seatToken, seatTickets };
  try {
    let res;
    if (body.action === "open") res = await openSeatChange({ member, orderId });
    else if (body.action === "quote") res = await quoteSeatChange(input);
    else if (body.action === "change") {
      const returnUrl = ownReturnUrl(request, body.returnUrl)?.split("#")[0];
      if (!returnUrl) return refuse("Missing return URL.", 400);
      res = await startSeatChange({ ...input, shownAmount, returnUrl });
    } else return refuse("Unknown action.", 400);
    return res.error ? refuse(res.error, res.status) : NextResponse.json(res);
  } catch (e) {
    console.error("[portal.seats]", e);
    return refuse("Something went wrong. Check your seats before trying again.", 500);
  }
}
