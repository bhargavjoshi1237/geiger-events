# Seat selling: build plan

Spec: `docs/superpowers/specs/2026-12-23-seat-selling-design.md`. Four parts are built side by side, so each file has one owner. Need a change in someone else's file? Say so in your report instead of editing it.

## Already built, don't change

| File | Gives you |
| --- | --- |
| `supabase/migrations/20261223130000_seat_selling.sql` | Table, functions, booking. Checked by `D:\geiger-work\events-local\selling_sql.mjs`. |
| `lib/seating/levels.js` | `seatPricing({ seating, paint, tickets })` gives `levelOf(seat)`, `ticketIdsOf(seat)`, `levels`. `eventLevels`, `inAnyLevel`. |
| `lib/seating/singles.js` | `strandedSeats(...)`, `strandedMessage(...)`, `rowBlocks`, `strandedInRun`. |
| `lib/orders/lines.js` | `orderLines(rawRow)`, `linesName`, `linesFromSeats`, `splitByLine`. |
| `lib/seating/zones.js` | `soldOnMap` and `seatlessProblem` know about levels. |
| `lib/supabase/seating.js` | `getEventSeating().paint`, `paintSeats`, `holdOffSale`, `releaseFromHold`, `giveSeats`, `moveSeat`; assignments carry `holdId` and `order`. |
| `lib/supabase/held_inventory.js` | Server only: `heldSeats` (with `rowLabel`), `sectionPaint`, `rowState`, `mapSections` (with geometry). |
| `lib/supabase/discounts.js` | `validateEventDiscount(id, code, { lines, addonUnit })` for a mixed order. |
| `lib/supabase/orders.js` | `buyTicket({ lines })`; `normalizeOrder().lines`. |
| `components/internal/shared/venue_chart.jsx` | `seatColorOf(seat, state)`; handle `seatsInBox(a, b)`, `seatAt(x, y)`; `panDisabled`. |

## Shapes everyone shares

- **What the buyer picked** (`seatSel`): today's fields plus `seatTickets: { [seatId]: ticketId }` and `lines: [{ ticketId, name, qty, price, seatIds }]` from `linesFromSeats`. `ticketId` is the first line's. `price` is that line's price.
- **Checkout request**: adds `seatTickets`. No prices.
- **`priceCheckout` result**: adds `lines: [{ ticketId, name, qty, price, unit, seatIds }]` when the order mixes tickets, else `null`; and `ticketSubtotal`, the exact sum of `unit × qty`. When mixed, `ticketName` is `linesName(lines)` and `price` and `unitPrice` are averages for display only.
- **`derivePricing`**: takes `lines` (null unless mixed) and returns `lines` with `unit`, plus `ticketSubtotal`. It must reach the same total as the server.
- **Add-ons, time slots and offerings** on a mixed order are offered only when every ticket in the order would get them, and cost the same per seat as today.
- **Group discount** never applies to a mixed order. **Order limit** is the smallest limit among its tickets.

## Parts

**A. Money and server.** `lib/events/checkout_pricing.js`, `lib/events/sale_checks.js`, `app/api/checkout/route.js`, `lib/stripe/fulfill-checkout.js`, `public_page/checkout/pricing.js`, `lib/events/purchasables.js`, `lib/events/slots.js`, and a new `app/api/orders/tickets-email/route.js`.

**B. Buyer's map and checkout.** `seat_picker.jsx`, `seat_offers.jsx`, everything in `public_page/checkout/` except `pricing.js`, `public_page/layouts/phone/tickets.jsx`, `lib/seating/offers.js`, `auto_pick.js`, `price_tiers.js`, and their tests.

**C. Organiser's seating tab.** `event_seating.jsx` and a new folder `components/internal/screens/events/seating/`.

**D. Everywhere an order is read.** Per-ticket counts, filters and money on dashboards, exports, the API, the portal, check-in, audiences, item issuing and the phone app.

## Checks for each part

Unit tests for pure rules, `npx eslint` on changed files, and `node --test` on the tests near them. No builds, no dev server, no git commands, nothing against the live database: the lead runs the browser journeys at the end.
