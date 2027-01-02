import { NextResponse } from "next/server";

import { listForSale } from "@/lib/portal/for_sale";
import { getSessionMember } from "@/lib/portal/session";

// Rooms and films the member could buy or rent on their own. Kept apart from what they can already open, which the phone app reads too.
export async function GET() {
  const member = await getSessionMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  return NextResponse.json({ items: await listForSale(member.email, member.name) });
}
