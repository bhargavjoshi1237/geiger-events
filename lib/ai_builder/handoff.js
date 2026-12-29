// Carries the first message from Create Event to the builder it opens. In memory only, so attached files survive the trip.
const waiting = new Map();

export const leaveStart = (eventId, message) => waiting.set(eventId, message);

export function takeStart(eventId) {
  const message = waiting.get(eventId) || null;
  waiting.delete(eventId);
  return message;
}
