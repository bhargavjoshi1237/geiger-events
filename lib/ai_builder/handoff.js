// What the builder should find when it opens again. In memory only, so attached files survive the trip.

// The first message, written in Create Event.
const starts = new Map();
export const leaveStart = (eventId, message) => starts.set(eventId, message);
export const readStart = (eventId) => starts.get(eventId) || null;
export const clearStart = (eventId) => starts.delete(eventId);

// What is in the message box, so closing the builder or opening another screen doesn't lose it.
const drafts = new Map();
export function keepDraft(eventId, draft) {
  drafts.set(eventId, draft);
}
export const readDraft = (eventId) => ({ text: "", files: [], picks: [], quote: "", ...drafts.get(eventId) });

// Messages that never went out go back into the box, in the order they were written.
export function returnToDraft(eventId, items) {
  if (!items.length) return;
  const all = [...items, readDraft(eventId)];
  keepDraft(eventId, { text: all.map((item) => item.text).filter(Boolean).join("\n\n"), files: all.flatMap((item) => item.files || []), picks: all.flatMap((item) => item.picks || []), quote: all.find((item) => item.quote)?.quote || "" });
}
