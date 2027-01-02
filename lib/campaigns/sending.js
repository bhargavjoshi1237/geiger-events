// The one switch for bulk sending. While it's off, campaigns and drip sequences are only written and saved: nothing is sent, scheduled or started.
export const SENDING_ON = false;
export const SENDING_OFF = "Sending isn't available yet.";

const BULK = new Set(["campaign", "sequence"]);
// Steps that hold a campaign back still work, so an old schedule can always be undone.
const ALWAYS = new Set(["unschedule", "pause", "draft"]);

// Whether a queued message has to stay where it is.
export const isHeld = (source) => !SENDING_ON && BULK.has(source);
export const mayRun = (action) => SENDING_ON || ALWAYS.has(action);
