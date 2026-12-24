import { connection } from "next/server";

import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { ReplyCard } from "@/components/guest_pages/reply_card";
import { loadSend } from "@/lib/messaging/public";

export const metadata = { title: "Reply to an invite", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function InviteReplyPage({ params, searchParams }) {
  await connection();
  const [{ id }, { answer }] = await Promise.all([params, searchParams]);
  const found = await loadSend(id);
  if (!found) return <GuestShell><GuestNotice title="This invite isn't valid any more">Ask the organizer to send you a new one.</GuestNotice></GuestShell>;
  if (found.test) return <GuestShell><GuestNotice title="This is a test email">In the real invite, this is where people say if they can come.</GuestNotice></GuestShell>;
  const { send, organizer, event } = found;
  if (!event) return <GuestShell organizer={organizer}><GuestNotice title="This event is no longer listed" /></GuestShell>;
  if (event.cancelled) return <GuestShell organizer={organizer}><GuestNotice title={`${event.name} was cancelled`}>There is nothing more you need to do.</GuestNotice></GuestShell>;
  return (
    <GuestShell organizer={organizer}>
      <ReplyCard id={id} event={event} saved={send.response} chosen={["yes", "no", "maybe"].includes(answer) ? answer : ""} eventUrl={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${event.id}`} />
    </GuestShell>
  );
}
