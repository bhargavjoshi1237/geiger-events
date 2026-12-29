// Carries the first message from Create Event to the builder it opens. In memory only, so attached files survive the trip.
const waiting = new Map();

export const leaveStart = (eventId, message) => waiting.set(eventId, message);
export const readStart = (eventId) => waiting.get(eventId) || null;
export const clearStart = (eventId) => waiting.delete(eventId);
