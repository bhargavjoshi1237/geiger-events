import { connection } from "next/server";

import { PublicShell } from "@/components/conference_public/public_shell";
import { SpeakerPage } from "@/components/conference_public/speaker_page";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { openLink } from "@/lib/conference/links";
import { speakerPage } from "@/lib/conference/speaker_server";

// A speaker's own page, opened from their email. Personal, so it's never indexed or cached.
export const metadata = { title: "Your speaker page", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token) {
  const opened = await openLink("speaker", token);
  if (opened.refused) return opened;
  return (await speakerPage(opened.sb, opened.link)) || { refused: "The organizer has removed this page." };
}

export default async function SpeakerRoute({ params }) {
  await connection();
  const token = decodeURIComponent((await params).token);
  const found = await load(token).catch((error) => {
    console.error("[e.speaker]", error);
    return { refused: "We couldn't load your page. Try again in a moment." };
  });
  if (found.refused) return <GuestShell><GuestNotice title="This page isn't open">{found.refused}</GuestNotice></GuestShell>;
  return (
    <PublicShell title={found.view.name || "Your speaker page"} intro={`From ${found.organizer}. Only you and the organizer's team can see this page.`}>
      <SpeakerPage token={token} initial={found.view} events={found.events} />
    </PublicShell>
  );
}
