"use client";

import { createClient } from "./client";
import { conferenceApi } from "./conference";
import { selectAll } from "./select_all";

// Who reviews which talk, and their scores. Read only; changes go through /api/conference/reviews.
async function read(label, build) {
  try {
    const { data, error } = await build(createClient());
    if (error) throw error;
    return data ?? [];
  } catch (e) {
    console.error(`[papers.${label}]`, e?.message || e);
    return null;
  }
}

const scores = (projectId) => read("scores", (sb) => sb.rpc("paper_scores", { p_project: projectId })).then((rows) => new Map((rows || []).map((r) => [r.paper_id, { asked: Number(r.asked) || 0, scored: Number(r.scored) || 0, average: r.average === null ? null : Number(r.average) }])));

export const listPaperReviews = (paperId) => read("reviews", (sb) => sb.from("paper_reviews").select("id,reviewer_id,score,comment,told_at,scored_at,created_at,reviewer:paper_reviewers(id,name,email)").eq("paper_id", paperId).order("created_at").order("id"));
export const listReviewers = (projectId) => read("reviewers", (sb) => selectAll(() => sb.from("paper_reviewers").select("id,name,email").eq("project_id", projectId).order("name").order("id")));

// Every reviewer with how many proposals they have and how many they scored.
export async function reviewersWithProgress(projectId) {
  const [reviewers, reviews] = await Promise.all([listReviewers(projectId), read("progress", (sb) => selectAll(() => sb.from("paper_reviews").select("id,reviewer_id,score").eq("project_id", projectId).order("id")))]);
  return reviewers && reviews && reviewers.map((r) => {
    const mine = reviews.filter((x) => x.reviewer_id === r.id);
    return { ...r, asked: mine.length, scored: mine.filter((x) => x.score).length };
  });
}

// The records API with what the reviewers said beside each proposal.
export const papersApi = {
  ...conferenceApi,
  async list(projectId, module) {
    const [rows, byPaper] = await Promise.all([conferenceApi.list(projectId, module), projectId ? scores(projectId) : new Map()]);
    return rows && rows.map((r) => ({ ...r, _reviews: byPaper.get(r.id) || null }));
  },
};
