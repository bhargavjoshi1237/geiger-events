// This browser's place in a waiting room. Kept per event, so a reload or a second tab keeps the place; the database reads it from a header.
let current = "";
const keyOf = (eventId) => `geiger.line.${eventId}`;

export const lineToken = () => current;

export function setLineToken(token) {
  current = token || "";
}

// Null when this browser has no place, or doesn't let pages store anything.
export function storedLineToken(eventId) {
  try {
    return window.localStorage.getItem(keyOf(eventId));
  } catch {
    return null;
  }
}

export function keepLineToken(eventId, token) {
  setLineToken(token);
  try {
    if (token) window.localStorage.setItem(keyOf(eventId), token);
    else window.localStorage.removeItem(keyOf(eventId));
  } catch {
    // Private windows can refuse storage; the place then lasts until the page is closed.
  }
}
