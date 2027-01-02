import { connection } from "next/server";

import { PublicRecording } from "@/components/conference_public/public_recording";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { publicRecording } from "@/lib/live/public_recording";

export const metadata = { title: "Recording", robots: { index: false, follow: false } };

export default async function PublicRecordingPage({ params }) {
  await connection();
  const { id } = await params;
  const recording = await publicRecording(id).catch((error) => {
    console.error("[r.recording]", error);
    return undefined;
  });
  if (recording === undefined) return <GuestShell><GuestNotice title="Couldn't load this recording">Try again in a moment.</GuestNotice></GuestShell>;
  if (!recording) return <GuestShell><GuestNotice title="This recording isn't shared">The organizer turned its public page off, or the link is incomplete.</GuestNotice></GuestShell>;
  return <PublicRecording recording={recording} />;
}
