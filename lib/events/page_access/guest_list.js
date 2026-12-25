// Reads "Ana Diaz <ana@x.com>, bo@y.com" the way people paste guest lists. Pure; used by the screen and checked again by the route.
export const MAX_INVITES_AT_ONCE = 200;
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]{2,}$/;

export function parseGuestList(text) {
  const people = [];
  const bad = [];
  const seen = new Set();
  for (const part of String(text || "").split(/[\n,;]+/)) {
    const entry = part.trim();
    if (!entry) continue;
    const named = /^(.*?)\s*<([^<>]+)>$/.exec(entry);
    const loose = named ? null : /^(.*\s)?(\S+@\S+)$/.exec(entry);
    const email = (named?.[2] || loose?.[2] || "").trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) {
      bad.push(entry.slice(0, 80));
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    people.push({ email, name: (named?.[1] || loose?.[1] || "").trim().replace(/^["']|["']$/g, "").slice(0, 120) });
  }
  return { people, bad };
}
