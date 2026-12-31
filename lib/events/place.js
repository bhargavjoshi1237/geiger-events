// Parts of a looked-up address that say little to someone who wants to know where to go.
const AREA = /\b(county|district|municipality|region|township|borough|province of|greater|metropolitan)\b/i;
const plain = (text) => String(text || "").trim().toLowerCase();

// An address for the top of the page: the street, the town and the state or country part. The whole one stays in the location section.
export function shortPlace(address, venue = "") {
  const parts = String(address || "").split(",").map((part) => part.trim()).filter(Boolean);
  // The venue is already named right above it.
  while (parts.length > 1 && plain(parts[0]) === plain(venue)) parts.shift();
  if (parts.length > 1 && /^\d+\w?$/.test(parts[0])) parts.splice(0, 2, `${parts[0]} ${parts[1]}`);
  if (parts.length <= 4) return parts.join(", ");
  const [street, ...rest] = parts;
  const known = rest.slice(0, -1).filter((part) => !/\d/.test(part) && !AREA.test(part));
  return [street, ...known.slice(-2)].join(", ");
}

const numbers = (text) => plain(text).match(/\d+\w*/g) || [];
// Words that come and go when the same address is written another way.
const LOOSE = new Set(["usa", "ave", "the", "and"]);
const words = (text) => (plain(text).match(/\p{L}{3,}/gu) || []).filter((word) => !LOOSE.has(word));

// Whether a new address only says the old one differently: a number at least, and nothing the old one didn't say. The same street in another town is another place.
export function samePlace(before, after) {
  const [had, has] = [numbers(before), numbers(after)];
  if (!has.length || has.some((number) => !had.includes(number))) return false;
  const old = new Set(words(before));
  const now = words(after);
  return now.length > 0 && now.every((word) => old.has(word));
}
