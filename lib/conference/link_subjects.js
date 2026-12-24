import { eventById, recordById } from "./db.js";
import { emailAffiliate } from "./affiliate_server.js";
import { emailPartner, partnerEvent } from "./partner_server.js";
import { emailPaper } from "./paper_server.js";
import { emailReviewer, reviewerById, reviewerEvent } from "./review_server.js";
import { emailSpeaker, eventFor, sessionsFor } from "./speaker_server.js";

// What each kind of personal page belongs to, and how its link is emailed.
export async function linkSubject(sb, kind, id) {
  if (kind === "affiliate") {
    const { data, error } = await sb.from("affiliates").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
    if (error) throw new Error(`affiliates: ${error.message}`);
    return data && { kind, id, projectId: data.project_id, email: data.email || "", row: data, event: async () => null };
  }
  if (kind === "reviewer") {
    const reviewer = await reviewerById(sb, id);
    return reviewer && { kind, id, projectId: reviewer.project_id, email: reviewer.email, row: reviewer, event: () => reviewerEvent(sb, reviewer) };
  }
  const row = kind === "partner" ? (await recordById(sb, id, "sponsor")) || (await recordById(sb, id, "exhibitor")) : await recordById(sb, id, kind);
  if (!row) return null;
  return {
    kind, id, projectId: row.project_id, email: row.config?.email || row.config?.contactEmail || "", row,
    event: async () => (kind === "speaker" ? eventFor(sb, row, await sessionsFor(sb, row)) : kind === "partner" ? partnerEvent(sb, row) : eventById(sb, row.config?.eventId)),
  };
}

const SEND = { speaker: emailSpeaker, partner: emailPartner, paper: emailPaper, affiliate: emailAffiliate, reviewer: emailReviewer };
export const emailLink = (sb, subject, options) => SEND[subject.kind](sb, subject.row, options);
