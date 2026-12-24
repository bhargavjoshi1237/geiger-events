import { connection } from "next/server";

import { AskCard } from "@/components/guest_pages/ask_card";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { isOpen, questionsOf } from "@/lib/community/questions";
import { respondent } from "@/lib/community/respondent";
import { loadPublic, mayAnswer, publicResults } from "@/lib/community/server";

export const metadata = { title: "Your answer", robots: { index: false, follow: false } };

export default async function AskPage({ params }) {
  await connection();
  const { id } = await params;
  const found = await loadPublic(id);
  if (!found) return <GuestShell><GuestNotice title="This page isn't open">The organizer may have closed it, or the link is incomplete.</GuestNotice></GuestShell>;
  const { sb, record, organizer } = found;
  const who = await respondent();
  if (!(await mayAnswer(sb, record, who.member))) {
    return (
      <GuestShell organizer={organizer}>
        <GuestNotice title={record.name}>
          {who.member ? "This is for a smaller group, and your email isn't on its list." : <>This is for guests only. <a className="font-medium text-foreground underline underline-offset-4" href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/members`}>Sign in to the guest portal</a>, then open the link again.</>}
        </GuestNotice>
      </GuestShell>
    );
  }
  const open = isOpen(record);
  const { data: mine } = who.key ? await sb.from("community_responses").select("answers").eq("record_id", record.id).eq("respondent_key", who.key).maybeSingle() : { data: null };
  const mayShow = record.config.showResults !== false && (mine || !open);
  const questions = questionsOf(record);
  if (open && !questions.length) return <GuestShell organizer={organizer}><GuestNotice title={record.name}>There are no questions here yet.</GuestNotice></GuestShell>;
  return (
    <GuestShell organizer={organizer}>
      <AskCard id={record.id} poll={record.module === "poll"} title={record.name} intro={record.config.intro || ""} questions={questions} open={open} saved={mine?.answers || null} results={mayShow ? await publicResults(sb, record) : null} />
    </GuestShell>
  );
}
