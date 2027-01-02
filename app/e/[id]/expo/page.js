import { connection } from "next/server";

import { PublicExpo } from "@/components/conference_public/public_expo";
import { PublicShell } from "@/components/conference_public/public_shell";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { expoVisitor, loadStands } from "@/lib/conference/expo_server";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";

const visit = async (params) => expoVisitor(null, (await params).id).catch((error) => {
  console.error("[e.expo]", error);
  return { failed: true };
});

export async function generateMetadata({ params }) {
  await connection();
  const visitor = await visit(params);
  const open = visitor.found && visitor.open;
  return { title: open ? `Sponsors and expo · ${visitor.event.name}` : "Sponsors and expo", ...(open && visitor.page.published && visitor.event.visibility === "Public" ? {} : { robots: { index: false, follow: false } }) };
}

export default async function ExpoPage({ params }) {
  await connection();
  const { id } = await params;
  const visitor = await visit(params);
  const back = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${id}`;
  if (visitor.failed) return <GuestShell><GuestNotice title="Couldn't load this page">Try again in a moment.</GuestNotice></GuestShell>;
  if (!visitor.found) return <GuestShell><GuestNotice title="This page isn't open">The organizer hasn&apos;t published it, or the link is incomplete.</GuestNotice></GuestShell>;
  if (!visitor.open) return <GuestShell><GuestNotice title="This event needs to be opened first">Go to the <a className="font-medium text-foreground underline underline-offset-4" href={back}>event page</a>, enter with your password or invitation, then come back.</GuestNotice></GuestShell>;
  const { event, staff, page } = visitor;
  return (
    <PublicShell event={{ name: event.name, when: eventWhen(event), where: eventWhere(event), href: back }} title="Sponsors and expo" notice={staff && !page.published ? "Only your team can see this. Switch the page on under Expo Booths to publish it." : ""}>
      <PublicExpo eventId={event.id} stands={await loadStands(visitor)} />
    </PublicShell>
  );
}
