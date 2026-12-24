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
