import { headers } from "next/headers";

import TransferOffer from "@/components/portal/transfer_offer";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { offerByToken } from "@/lib/orders/transfers";
import { getSessionMember } from "@/lib/portal/session";
import { adminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Your ticket · Geiger Events", robots: { index: false, follow: false }, referrer: "no-referrer" };

// The link in a ticket offer's email. The token is the key, so the new holder needs no account to answer.
export default async function TransferPage({ params }) {
  const { token } = await params;
  const [member, headerList] = await Promise.all([getSessionMember(), headers()]);
  let offer = null;
  let problem = "";
  try {
    if (!(await underLimit(adminClient(), `transfer-page:${callerKey({ headers: headerList })}`, 30, 60))) problem = "Too many tries. Please wait a minute, then reload the page.";
    else offer = token.length <= 100 ? await offerByToken(token) : null;
  } catch (e) {
    console.error("[transfer.page]", e);
    problem = "We couldn't load this ticket. Please reload the page in a minute.";
  }
  return <TransferOffer token={token} offer={offer} problem={problem} signedInAs={member?.email || ""} />;
}
