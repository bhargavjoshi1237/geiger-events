// Ticket codes that refresh by themselves. The code on a phone is signed for the half minute it is shown in, so a copy soon stops working.
// Pure: the server makes the codes, and the server or a door device without signal checks them with the event's key.

export const STEP_MS = 30_000;
// A code is taken for up to 90 seconds, and one step early because no two clocks agree.
const LATE = 2;
const EARLY = 1;
// Case doesn't matter, because handheld scanners type the code like a keyboard.
const SHAPE = /\bG1\.([0-9a-f-]{36})\.([0-9a-z]{1,9})\.([0-9a-f]{20})\b/i;

export const stepAt = (ms) => Math.floor(ms / STEP_MS);

const bytes = (hex) => Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));
const keyFor = (key) => crypto.subtle.importKey("raw", bytes(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

async function signature(signer, id, step) {
  const signed = await crypto.subtle.sign("HMAC", signer, new TextEncoder().encode(`${id}|${step}`));
  return Array.from(new Uint8Array(signed).slice(0, 10), (n) => n.toString(16).padStart(2, "0")).join("");
}

// `count` codes for one ticket, one per step from `from` on.
export async function liveCodes(key, id, from, count) {
  const signer = await keyFor(key);
  const ticket = String(id).toLowerCase();
  return Promise.all(Array.from({ length: count }, async (_, i) => `G1.${ticket}.${(from + i).toString(36)}.${await signature(signer, ticket, from + i)}`));
}

// Why a scanned code can't open the door for `ticketId`: "copy" when it isn't a refreshing code at all, "expired", "fake", or null when it is good.
// The ticket is compared too, or a good code for one ticket could be sent along with the id of another.
export async function liveCodeProblem(key, text, ticketId, now) {
  const [, id, at, given] = String(text ?? "").match(SHAPE) || [];
  if (!id) return "copy";
  if (id.toLowerCase() !== String(ticketId).toLowerCase()) return "fake";
  const step = parseInt(at, 36);
  if ((await signature(await keyFor(key), id.toLowerCase(), step)) !== given.toLowerCase()) return "fake";
  const age = stepAt(now) - step;
  return age > LATE || age < -EARLY ? "expired" : null;
}

const STAFF = {
  copy: "This may be a copy. Ask the guest to open the ticket in their account and show the code there",
  expired: "This code is too old. Ask the guest to open the ticket in their account and show the code there",
  fake: "This code isn't genuine. Check the guest's ID and order before you let them in",
};
export const liveCodeStaffText = (problem) => STAFF[problem] || STAFF.copy;
