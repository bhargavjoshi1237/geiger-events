import { connection } from "next/server";

import { PublicShell } from "@/components/conference_public/public_shell";
import { PublicAgenda } from "@/components/conference_public/public_agenda";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { agendaVisitor, loadAgenda } from "@/lib/agenda/server";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { safeZone, tzAbbrev } from "@/lib/meetings/time";

const visit = async (params) => agendaVisitor(null, (await params).id).catch((error) => {
  console.error("[e.agenda]", error);
  return { failed: true };
});

export async function generateMetadata({ params }) {
  await connection();
  const visitor = await visit(params);
  const open = visitor.found && visitor.open;
  // A locked event or a draft gives nothing away in its title and stays out of search.
  return { title: open ? `Agenda · ${visitor.event.name}` : "Agenda", ...(open && visitor.page.published && visitor.event.visibility === "Public" ? {} : { robots: { index: false, follow: false } }) };
}

export default async function AgendaPage({ params }) {
  await connection();
  const { id } = await params;
  const visitor = await visit(params);
  const back = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${id}`;
  if (visitor.failed) return <GuestShell><GuestNotice title="Couldn't load the agenda">Try again in a moment.</GuestNotice></GuestShell>;
  if (!visitor.found) return <GuestShell><GuestNotice title="This agenda isn't open">The organizer hasn&apos;t published it, or the link is incomplete.</GuestNotice></GuestShell>;
  if (!visitor.open) return <GuestShell><GuestNotice title="This event needs to be opened first">Go to the <a className="font-medium text-foreground underline underline-offset-4" href={back}>event page</a>, enter with your password or invitation, then come back.</GuestNotice></GuestShell>;
  const { event, staff, page } = visitor;
  const zone = safeZone(event.timezone);
  return (
    <PublicShell event={{ name: event.name, organizer: event.organizer, when: eventWhen(event), where: eventWhere(event), href: back }} title="Agenda" notice={staff && !page.published ? "Only your team can see this. Switch the agenda on in Agenda Builder to publish it." : ""}>
      <PublicAgenda eventId={event.id} initial={await loadAgenda(visitor)} signedIn={visitor.emails.length > 0} guest={visitor.guest} email={visitor.email} zoneLabel={tzAbbrev(zone)} />
    </PublicShell>
  );
}
