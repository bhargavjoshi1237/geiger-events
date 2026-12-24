import { connection } from "next/server";

import { PaperForm } from "@/components/conference_public/paper_form";
import { PublicShell } from "@/components/conference_public/public_shell";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { callVisitor } from "@/lib/conference/paper_server";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";

const visit = async (params) => callVisitor(null, (await params).id).catch((error) => {
  console.error("[e.papers]", error);
  return { failed: true };
});

export async function generateMetadata({ params }) {
  await connection();
  const visitor = await visit(params);
  return { title: visitor.found ? `Submit a talk · ${visitor.event.name}` : "Submit a talk", ...(visitor.found && visitor.open && visitor.event.visibility === "Public" ? {} : { robots: { index: false, follow: false } }) };
}

export default async function PapersPage({ params }) {
  await connection();
  const { id } = await params;
  const visitor = await visit(params);
  if (visitor.failed) return <GuestShell><GuestNotice title="Couldn't load this page">Try again in a moment.</GuestNotice></GuestShell>;
  if (!visitor.found) return <GuestShell><GuestNotice title="This page isn't open">This event isn&apos;t taking talk proposals, or the link is incomplete.</GuestNotice></GuestShell>;
  const { event, call, open, staff, entered } = visitor;
  const facts = entered ? { when: eventWhen(event), where: eventWhere(event) } : {};
  return (
    <PublicShell event={{ name: event.name, ...facts, href: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${id}` }} title="Submit a talk" notice={staff && !open ? "Only your team can see this. Open the call for papers to take proposals." : ""}>
      {open || staff ? <PaperForm eventId={event.id} call={{ intro: call.intro || "", closesOn: call.closesOn || "", tracks: call.tracks || [] }} disabled={!open} /> : <GuestNotice title="The call for papers has closed">Thank you to everyone who sent a talk. If you did, the link in your email still works.</GuestNotice>}
    </PublicShell>
  );
}
