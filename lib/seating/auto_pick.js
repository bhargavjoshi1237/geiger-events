import { buildSeatOffers, suggestOffer } from "./offers.js";

// "Selection by price": the best block together for one ticket, on any chair that sells under it, or why the buyer has to choose on the map.
// reason is "none" when nothing fits, and "accessible" when only accessible spaces would. `noSingles` skips blocks that leave a lone seat.
export function pickBestBlock({ sections, seats, taken, sectionTiers, levels, paint, ticket, quantity, aspect, quality, noSingles }) {
  const offer = suggestOffer(
    buildSeatOffers({ sections, seats, taken, sectionTiers, levels, paint, tickets: ticket ? [ticket] : [], aspect, quantity, quality, noSingles }),
  );
  if (!offer) return { offer: null, reason: "none" };
  if (offer.accessible) return { offer: null, reason: "accessible" };
  return { offer, reason: "" };
}
