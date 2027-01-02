import { checkAnswers, isOpen, questionsOf } from "@/lib/community/questions";
import { respondent } from "@/lib/community/respondent";
import { loadPublic, mayAnswer, publicResults, saveAnswers } from "@/lib/community/server";
import { allowHit, callerKey } from "@/lib/messaging/public";

const no = (error, status) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

// POST { answers: { questionId: value } } from the public poll or survey page. Answering again replaces the earlier answer.
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const found = await loadPublic(id);
    if (!found) return no("This link isn't valid any more.", 404);
    const { sb, record } = found;
    // One room shares one address, so the limit is roomy.
    if (!(await allowHit(sb, `ask:${record.id}:${callerKey(request)}`, 300, 600))) return no("Too many answers from this network just now. Wait a few minutes and try again.", 429);
    if (!isOpen(record)) return no("This isn't taking answers any more.", 409);
    const body = await request.json().catch(() => ({}));
    const checked = checkAnswers(questionsOf(record), body?.answers);
    if (checked.error) return no(checked.error, 400);
    const who = await respondent({ create: true });
    if (!(await mayAnswer(sb, record, who.member))) return no(who.member ? "This is for a smaller group, and your email isn't on its list." : "Sign in to the guest portal to answer this.", 403);
    const saved = await saveAnswers(sb, record, { key: who.key, answers: checked.answers, name: who.member?.name, email: who.member?.email });
    if (saved.error) return no(saved.error, saved.status);
    return Response.json({ ok: true, results: record.config.showResults === false ? null : await publicResults(sb, record) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[community.respond]", e);
    return no("That didn't save. Please try again.", 500);
  }
}
