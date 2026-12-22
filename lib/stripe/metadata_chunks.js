// Stripe caps a metadata value at 500 characters, so longer JSON is split over `key`, `key_1`, `key_2`…

const PART_SIZE = 490;

// Escaped to ASCII so a split can never land inside a multi-byte character.
const asciiJson = (value) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// The metadata entries for `value`, or null when it needs more than `maxParts` keys.
export function packMetadata(key, value, maxParts = 12) {
  if (value == null) return { [key]: "" };
  const text = asciiJson(value);
  const parts = Math.ceil(text.length / PART_SIZE);
  if (parts > maxParts) return null;
  return Object.fromEntries(
    Array.from({ length: parts }, (_, i) => [i ? `${key}_${i}` : key, text.slice(i * PART_SIZE, (i + 1) * PART_SIZE)]),
  );
}

export function unpackMetadata(metadata, key) {
  let text = metadata?.[key] || "";
  for (let i = 1; metadata?.[`${key}_${i}`]; i++) text += metadata[`${key}_${i}`];
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
