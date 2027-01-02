import { connection } from "next/server";

import { PartnerPage } from "@/components/conference_public/partner_page";
import { PublicShell } from "@/components/conference_public/public_shell";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { openLink } from "@/lib/conference/links";
import { partnerPage } from "@/lib/conference/partner_server";

// A sponsor's or exhibitor's own page, opened from their email. Personal, so it's never indexed or cached.
export const metadata = { title: "Your event page", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token) {
  const opened = await openLink("partner", token);
  if (opened.refused) return opened;
  return (await partnerPage(opened.sb, opened.link)) || { refused: "The organizer has removed this page." };
}

export default async function PartnerRoute({ params }) {
  await connection();
  const token = decodeURIComponent((await params).token);
  const found = await load(token).catch((error) => {
    console.error("[e.partner]", error);
    return { refused: "We couldn't load your page. Try again in a moment." };
  });
  if (found.refused) return <GuestShell><GuestNotice title="This page isn't open">{found.refused}</GuestNotice></GuestShell>;
  return (
    <PublicShell title={found.view.name || "Your page"} intro={`From ${found.organizer}. Anyone with this link can edit the page and see your leads, so share it only with your team.`}>
      <PartnerPage token={token} initial={found.view} events={found.events} />
    </PublicShell>
  );
}
