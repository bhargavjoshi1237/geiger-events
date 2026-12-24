import { connection } from "next/server";

import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { UnsubscribeCard } from "@/components/guest_pages/unsubscribe_card";
import { loadSend, maskAddress } from "@/lib/messaging/public";

export const metadata = { title: "Unsubscribe", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function UnsubscribePage({ params }) {
  await connection();
  const { id } = await params;
  const found = await loadSend(id);
  if (!found) return <GuestShell><GuestNotice title="This link isn't valid any more">Use the link in the newest email you got from the organizer.</GuestNotice></GuestShell>;
  if (found.test) return <GuestShell><GuestNotice title="This is a test email">In the real email, this is where people unsubscribe.</GuestNotice></GuestShell>;
  const { sb, send, organizer } = found;
  const { data } = await sb.from("message_optouts").select("id").eq("project_id", send.project_id).eq("channel", send.channel).eq("address", send.address.toLowerCase()).maybeSingle();
  return (
    <GuestShell organizer={organizer}>
      <UnsubscribeCard id={id} organizer={organizer} address={maskAddress(send.address, send.channel)} channel={send.channel} alreadyOut={Boolean(data)} />
    </GuestShell>
  );
}
