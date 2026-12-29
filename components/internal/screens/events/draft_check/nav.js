import { ListChecks } from "lucide-react";

export const DRAFT_CHECK_ITEM = {
  key: "draftcheck",
  label: "Check Your Draft",
  icon: ListChecks,
  desc: "What we filled in, where it came from, and what still needs you.",
  ownHeader: true,
};

export const hasDraftCheck = (event) => Boolean(event?.draftCheck) && event.status === "Draft";

// Shows the checklist right under Overview while the event is still a draft that has one.
export function withDraftCheckNav(groups, event) {
  if (!hasDraftCheck(event)) return groups;
  return groups.map((group, i) => (i === 0 ? { ...group, items: [group.items[0], DRAFT_CHECK_ITEM, ...group.items.slice(1)] } : group));
}
