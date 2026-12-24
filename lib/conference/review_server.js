import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { selectAll } from "@/lib/supabase/select_all";

import { recordById, records, rows } from "./db.js";
import { fileUrl } from "./files.js";
import { reviewerInput, reviewInput } from "./input.js";
import { ensureLink, isId, linkPath, markSent, revokeLink } from "./links.js";
import { organizerName, p, sendConferenceEmail } from "./mail.js";
import { authorStatus, reviewItem } from "./papers.js";

const REVIEWER = "id,project_id,name,email";
const REVIEW = "id,project_id,paper_id,reviewer_id,score,comment,told_at,scored_at,created_at";
const lower = (v) => String(v || "").trim().toLowerCase();

export async function reviewerById(sb, id) {
  const [row] = await rows(sb.from("paper_reviewers").select(REVIEWER).eq("id", id), "reviewer");
  return row || null;
}
export async function reviewById(sb, id) {
  const [row] = await rows(sb.from("paper_reviews").select(REVIEW).eq("id", id), "review");
  return row || null;
}

// The reviewer behind an email address, added the first time. A project has each address once.
export async function addReviewer(sb, { projectId, userId, body }) {
  const input = reviewerInput(body);
  if (input.error) return input;
  await rows(sb.from("paper_reviewers").upsert({ project_id: projectId, ...input.values, created_by: userId || null }, { onConflict: "project_id,email", ignoreDuplicates: true }), "reviewer");
  const [reviewer] = await rows(sb.from("paper_reviewers").select(REVIEWER).eq("project_id", projectId).eq("email", input.values.email), "reviewer");
  return { reviewer };
}

// Asks a reviewer for one proposal, or for every open one when no proposal is given. Nobody is emailed here.
export async function assignReviewer(sb, reviewer, paper = null) {
  if (paper && lower(paper.config?.email) === reviewer.email) return { error: "They sent this proposal in, so they can't review it." };
  if (paper && authorStatus(paper) !== "In review") return { error: "This proposal is already settled." };
  const result = await rows(sb.rpc("assign_paper_reviewer", { p_reviewer: reviewer.id, p_paper: paper?.id || null }), "assign");
  if (result.error) return { error: "That reviewer wasn't found. Reload the page." };
  return { added: Number(result.added) || 0, status: paper ? (await recordById(sb, paper.id, "paper"))?.status : undefined };
}

export const dropReview = (sb, review) => rows(sb.from("paper_reviews").delete().eq("id", review.id).select("id"), "review");

// Takes a reviewer off every proposal, with the scores they gave. Their link stops working.
export async function dropReviewer(sb, reviewer) {
  await revokeLink(sb, "reviewer", reviewer.id);
  await rows(sb.from("paper_reviewers").delete().eq("id", reviewer.id).select("id"), "reviewer");
}

const reviewsOf = (sb, reviewer) => rows(selectAll(() => sb.from("paper_reviews").select(REVIEW).eq("reviewer_id", reviewer.id).order("created_at").order("id")), "reviews");

// The proposals and events behind some reviews. Reads by id only for short lists, because a long one doesn't fit in an address.
async function behind(sb, projectId, reviews) {
  const ids = new Set(reviews.map((r) => r.paper_id));
  if (!ids.size) return { papers: new Map(), events: new Map() };
  const found = (await records(sb, projectId, "paper", (q) => (ids.size <= 80 ? q.in("id", [...ids]) : q))).filter((x) => ids.has(x.id));
  const eventIds = [...new Set(found.map((x) => x.config?.eventId).filter(isId))].slice(0, 80);
  const events = eventIds.length ? await rows(sb.from("events").select("id,name,event_date,organizer").in("id", eventIds).is("deleted_at", null), "events") : [];
  return { papers: new Map(found.map((x) => [x.id, x])), events: new Map(events.map((e) => [e.id, e])) };
}

// The event a reviewer's link lasts for: the latest one they have proposals of.
export async function reviewerEvent(sb, reviewer) {
  const { events } = await behind(sb, reviewer.project_id, await reviewsOf(sb, reviewer));
  return [...events.values()].sort((a, b) => String(b.event_date || "").localeCompare(String(a.event_date || "")))[0] || null;
}

// Emails a reviewer their link and what's still waiting for a score. Sending it again is the reminder.
export async function emailReviewer(sb, reviewer, { userId, request } = {}) {
  const reviews = await reviewsOf(sb, reviewer);
  const { papers, events } = await behind(sb, reviewer.project_id, reviews);
  const waiting = reviews.filter((r) => !r.score && papers.has(r.paper_id) && authorStatus(papers.get(r.paper_id)) === "In review");
  if (!waiting.length) return { error: "Nothing is waiting for a score from them. Give them a proposal first." };
  const about = [...new Set(waiting.map((r) => papers.get(r.paper_id).config?.eventId))].map((id) => events.get(id)).filter(Boolean);
  const event = [...events.values()].sort((a, b) => String(b.event_date || "").localeCompare(String(a.event_date || "")))[0] || null;
  const link = await ensureLink(sb, { projectId: reviewer.project_id, kind: "reviewer", subjectId: reviewer.id, event, email: reviewer.email, userId });
  const organizer = await organizerName(sb, reviewer.project_id, about[0]);
  const talks = `${waiting.length} ${waiting.length === 1 ? "talk" : "talks"}`;
  const where = about.length === 1 ? ` for ${about[0].name}` : "";
  const result = await sendConferenceEmail({
    projectId: reviewer.project_id, notification: "paper_review_request", to: reviewer.email, organizer,
    mail: {
      subject: `${talks} to review${where}`, name: reviewer.name,
      body: p(`${organizer} would like your view on ${talks}${where}. Give each a score from 1 to 5 and say why.`) + p("Only the organizer sees your scores and comments. The people who sent the talks don't."),
      cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label: "Read the talks" }, footer: "This page is yours alone, so please don't forward the link.",
    },
  });
  if (result.skipped) return { error: "This email is switched off under Settings, Notifications. Copy the link and send it yourself." };
  if (!result.ok) return { error: "The email couldn't be sent. Copy the link and send it yourself, or try again." };
  await markSent(sb, link);
  await rows(sb.from("paper_reviews").update({ told_at: new Date().toISOString() }).eq("reviewer_id", reviewer.id).is("told_at", null).select("id"), "told");
  return { sent: true };
}

// Everything on a reviewer's own page. Other reviewers and their scores are never on it.
export async function reviewerPage(sb, link) {
  const reviewer = await reviewerById(sb, link.subject_id);
  if (!reviewer) return null;
  const reviews = await reviewsOf(sb, reviewer);
  const { papers, events } = await behind(sb, reviewer.project_id, reviews);
  const shown = reviews.filter((r) => papers.has(r.paper_id));
  const files = shown.length ? await rows(selectAll(() => sb.from("conference_files").select("id,record_id,name,size").eq("project_id", reviewer.project_id).not("ready_at", "is", null).order("created_at").order("id")), "files") : [];
  const items = shown.map((r) => {
    const paper = papers.get(r.paper_id);
    return reviewItem(r, paper, { event: events.get(paper.config?.eventId), files: files.filter((f) => f.record_id === paper.id) });
  });
  return { organizer: await organizerName(sb, reviewer.project_id, events.size === 1 ? [...events.values()][0] : null), view: { name: reviewer.name, items } };
}

// The review and its proposal, when both are really this reviewer's.
async function ownReview(sb, link, reviewId) {
  const review = isId(reviewId) ? await reviewById(sb, reviewId) : null;
  if (!review || review.reviewer_id !== link.subject_id) return null;
  const paper = await recordById(sb, review.paper_id, "paper");
  return paper && { review, paper };
}

export async function saveReview(sb, link, body) {
  const own = await ownReview(sb, link, body?.id);
  if (!own) return { error: "This proposal isn't on your list any more.", status: 404 };
  if (authorStatus(own.paper) !== "In review") return { error: "This proposal has been settled, so scores can't change any more.", status: 409 };
  const input = reviewInput(body);
  if (input.error) return input;
  const [saved] = await rows(sb.from("paper_reviews").update({ ...input.values, scored_at: new Date().toISOString() }).eq("id", own.review.id).eq("reviewer_id", link.subject_id).select(REVIEW), "review");
  return saved ? { score: saved.score, comment: saved.comment, scoredAt: saved.scored_at } : { error: "This proposal isn't on your list any more.", status: 404 };
}

export async function reviewFile(sb, link, body) {
  const own = await ownReview(sb, link, body?.id);
  const url = own && isId(body?.fileId) ? await fileUrl(sb, own.paper.id, body.fileId) : null;
  return url ? { url } : { error: "That file wasn't found.", status: 404 };
}
