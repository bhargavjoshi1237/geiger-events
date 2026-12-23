import { buildSeatOffers, suggestOffer } from "./offers.js";

// "Selection by price": the best block together for one ticket, or why the buyer has to choose on the map.
// reason is "none" when nothing fits, and "accessible" when only accessible spaces would.
export function pickBestBlock({ sections, seats, taken, sectionTiers, ticket, quantity, aspect, quality }) {
  const offer = suggestOffer(
    buildSeatOffers({ sections, seats, taken, sectionTiers, tickets: ticket ? [ticket] : [], aspect, quantity, quality }),
  );
  if (!offer) return { offer: null, reason: "none" };
  if (offer.accessible) return { offer: null, reason: "accessible" };
  return { offer, reason: "" };
}
