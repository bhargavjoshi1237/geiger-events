// The call for papers: when it's open, and what an author may see and do. Pure.

export const DEFAULT_CALL = { open: false, closesOn: "", tracks: [], intro: "" };
export const callOf = (event) => {
  const saved = event?.metadata?.callForPapers ?? event?.callForPapers;
  return { ...DEFAULT_CALL, ...(saved && typeof saved === "object" ? saved : {}) };
};

// Open until the end of the closing day in the event's own time zone. `today` is that zone's YYYY-MM-DD.
export const callIsOpen = (call, today) => call.open === true && (!call.closesOn || today <= call.closesOn);

export const DECISIONS = { Accepted: "accepted", Waitlisted: "on the waiting list", Rejected: "not selected" };

// What an author is told. A decision shows only once the team has sent it, never while they're still weighing it up.
export function authorStatus(paper) {
  if (paper.status === "Withdrawn") return "Withdrawn";
  const told = paper.config?.decision;
  return DECISIONS[told] ? told : "In review";
}
export const canEditPaper = (paper, call, today) => authorStatus(paper) === "In review" && callIsOpen(call, today);

export const SCORES = [[1, "Not a fit"], [2, "Weak"], [3, "Fair"], [4, "Good"], [5, "Must have"]];

// The average of the scores that are in, to one decimal, or null while there are none.
export function averageScore(reviews) {
  const scores = reviews.map((r) => Number(r.score)).filter((n) => n >= 1 && n <= 5);
  return scores.length ? Math.round((scores.reduce((sum, n) => sum + n, 0) / scores.length) * 10) / 10 : null;
}

// One proposal as its reviewer sees it: never the author's address, other people's scores or the decision, only that it's settled.
export function reviewItem(review, paper, { event = null, files = [] } = {}) {
  const c = paper.config || {};
  return {
    id: review.id, title: paper.name || "Untitled talk", abstract: c.abstract || "", author: c.authorName || "", company: c.company || "", bio: c.bio || "", track: c.track || "", format: c.format || "Talk", links: Array.isArray(c.links) ? c.links : [],
    files: files.map((f) => ({ id: f.id, name: f.name, size: Number(f.size) || 0 })), event: event?.name || "", score: review.score || 0, comment: review.comment || "", scoredAt: review.scored_at || "", closed: authorStatus(paper) !== "In review",
  };
}
