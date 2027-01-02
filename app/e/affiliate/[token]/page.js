import { connection } from "next/server";

import { AffiliatePage } from "@/components/conference_public/affiliate_page";
import { PublicShell } from "@/components/conference_public/public_shell";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { affiliatePage } from "@/lib/conference/affiliate_server";
import { openLink } from "@/lib/conference/links";

// An affiliate's own page, opened from their email. Personal, so it's never indexed or cached.
export const metadata = { title: "Your affiliate page", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token) {
  const opened = await openLink("affiliate", token);
  if (opened.refused) return opened;
  return (await affiliatePage(opened.sb, opened.link)) || { refused: "The organizer has removed this page." };
}

export default async function AffiliateRoute({ params }) {
  await connection();
  const token = decodeURIComponent((await params).token);
  const found = await load(token).catch((error) => {
    console.error("[e.affiliate]", error);
    return { refused: "We couldn't load your page. Try again in a moment." };
  });
  if (found.refused) return <GuestShell><GuestNotice title="This page isn't open">{found.refused}</GuestNotice></GuestShell>;
  return (
    <PublicShell title={`Hi ${found.view.name || "there"}`} intro={`Your links and earnings with ${found.organizer}.`}>
      <AffiliatePage token={token} initial={found.view} organizer={found.organizer} />
    </PublicShell>
  );
}
