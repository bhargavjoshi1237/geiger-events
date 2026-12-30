import { openItems } from "../events/draft_check.js";

// What a page needs before people can use it, and the section that adds each part. Nothing here stops anyone from publishing.
export function publishList(event) {
  const place = event.venue || event.address || event.city || event.type === "Online";
  const answers = openItems(event.draftCheck).length;
  return [
    { label: "Date and place", done: Boolean(event.date && event.time && place), section: "location" },
    { label: "Tickets and prices", done: Boolean(event.tickets?.length), section: "tickets" },
    { label: "Cover picture", done: Boolean(event.coverUrl), section: "cover" },
    { label: "Summary", done: Boolean(event.summary), section: "basics" },
    ...(answers ? [{ label: `${answers} ${answers === 1 ? "answer" : "answers"} to check`, done: false, section: "draftcheck", action: "Check" }] : []),
  ];
}
