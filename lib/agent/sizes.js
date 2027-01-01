import { TEXTS, TEXT_SIZE, sizeFits } from "../events/text_sizes.js";
import { refuse } from "./refuse.js";

// Text sizes as the assistant sends them, the same way for phones and for the whole page.

export const SIZES_SCHEMA = { type: "object", description: `Sizes of single texts in percent of usual, ${TEXT_SIZE.min} to ${TEXT_SIZE.max}, by the name in brackets in look_at_page or <selected>, such as {"facts-details": 85}.` };

export function checkSizes(sizes = {}, names) {
  for (const [name, size] of Object.entries(sizes)) {
    if (!names.includes(name)) throw refuse(`text_sizes has no "${name}". It has: ${names.map((key) => `${key} (${TEXTS[key]})`).join(", ")}.`);
    if (!sizeFits(size)) throw refuse(`${name} must be a number from ${TEXT_SIZE.min} to ${TEXT_SIZE.max}.`);
  }
  return sizes;
}
