import { connection } from "next/server";

import { PublicShell } from "@/components/conference_public/public_shell";
import { PublicWatch } from "@/components/conference_public/public_watch";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { loadWatch, watchVisitor } from "@/lib/live/watch_server";

// Everything people can watch or join online at one event. The addresses of rooms are only given out when someone opens one.
export const metadata = { title: "Watch online", robots: { index: false, follow: false } };

export default async function WatchPage({ params, searchParams }) {
  await connection();
  const { id } = await params;
  const asked = (await searchParams) || {};
  const room = String(asked.room || "");
  // Set when someone comes back from paying for one room or film.
  const purchase = asked.bought ? { id: String(asked.bought), sessionId: String(asked.session_id || "") } : null;
  const back = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${id}`;
  const loaded = await watchVisitor(null, id).then(async (visitor) => ({ visitor, watch: visitor.found && visitor.open ? await loadWatch(visitor) : null })).catch((error) => {
    console.error("[e.watch]", error);
    return null;
  });
  if (!loaded) return <GuestShell><GuestNotice title="Couldn't load this page">Try again in a moment.</GuestNotice></GuestShell>;
  const { visitor, watch } = loaded;
  if (!visitor.found) return <GuestShell><GuestNotice title="This page isn't open">The organizer hasn&apos;t published this event, or the link is incomplete.</GuestNotice></GuestShell>;
  if (!visitor.open) return <GuestShell><GuestNotice title="This event needs to be opened first">Go to the <a className="font-medium text-foreground underline underline-offset-4" href={back}>event page</a>, enter with your password or invitation, then come back.</GuestNotice></GuestShell>;
  const { event } = visitor;
  return (
    <PublicShell event={{ name: event.name, when: eventWhen(event), where: eventWhere(event), href: back }} title="Watch online" notice={visitor.staff ? "You're on this event's team, so every room opens for you, even before it starts." : ""}>
      <PublicWatch eventId={event.id} initial={watch.items} videos={watch.videos} startRoom={room} purchase={purchase} signedIn={visitor.emails.length > 0} guest={visitor.guest} email={visitor.email} />
    </PublicShell>
  );
}
