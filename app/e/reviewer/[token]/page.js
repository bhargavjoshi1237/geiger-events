import { connection } from "next/server";

import { PublicShell } from "@/components/conference_public/public_shell";
import { ReviewerPage } from "@/components/conference_public/reviewer_page";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { openLink } from "@/lib/conference/links";
import { reviewerPage } from "@/lib/conference/review_server";

// The talks one reviewer was asked to score, opened from their email. Personal, so it's never indexed or cached.
export const metadata = { title: "Talks to review", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token) {
  const opened = await openLink("reviewer", token);
  if (opened.refused) return opened;
  return (await reviewerPage(opened.sb, opened.link)) || { refused: "The organizer has closed this review." };
}

export default async function ReviewerRoute({ params }) {
  await connection();
  const token = decodeURIComponent((await params).token);
  const found = await load(token).catch((error) => {
    console.error("[e.reviewer]", error);
    return { refused: "We couldn't load your talks. Try again in a moment." };
  });
  if (found.refused) return <GuestShell><GuestNotice title="This page isn't open">{found.refused}</GuestNotice></GuestShell>;
  return (
    <PublicShell title="Talks to review" intro={`For ${found.organizer}. Only they see your scores and comments.`}>
      <ReviewerPage token={token} initial={found.view} organizer={found.organizer} />
    </PublicShell>
  );
}
