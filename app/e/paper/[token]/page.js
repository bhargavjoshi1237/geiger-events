import { connection } from "next/server";

import { AuthorPage } from "@/components/conference_public/paper_form";
import { PublicShell } from "@/components/conference_public/public_shell";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { openLink } from "@/lib/conference/links";
import { paperPage } from "@/lib/conference/paper_server";

// An author's own proposal, opened from their email. Personal, so it's never indexed or cached.
export const metadata = { title: "Your talk proposal", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token) {
  const opened = await openLink("paper", token);
  if (opened.refused) return opened;
  return (await paperPage(opened.sb, opened.link)) || { refused: "The organizer has removed this proposal." };
}

export default async function AuthorRoute({ params }) {
  await connection();
  const token = decodeURIComponent((await params).token);
  const found = await load(token).catch((error) => {
    console.error("[e.paper]", error);
    return { refused: "We couldn't load your proposal. Try again in a moment." };
  });
  if (found.refused) return <GuestShell><GuestNotice title="This page isn't open">{found.refused}</GuestNotice></GuestShell>;
  return (
    <PublicShell event={found.view.event || undefined} title={found.view.title} intro={found.view.event ? "" : `Sent to ${found.organizer}`}>
      <AuthorPage token={token} initial={found.view} />
    </PublicShell>
  );
}
