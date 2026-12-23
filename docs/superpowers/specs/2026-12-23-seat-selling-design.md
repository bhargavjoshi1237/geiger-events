# Seat selling: price levels, named holds, no lone seats, box office

Approved 2026-12-23. Phase 2 of the Ticketmaster comparison. Builds on `2026-07-26-reserved-seating-design.md`.

## What the organiser gets

1. **Price levels.** A level has a name, a colour and one or more of the event's tickets (Adult, Child). It is painted onto sections, rows or single seats. The nearest paint wins: seat, then row, then section, then the section's plain ticket (`sectionTiers`). Events without levels behave exactly as before.
2. **Mixed orders.** One order can hold seats sold under different tickets. The buyer picks the ticket for each seat when its level has several.
3. **Named holds.** The organiser makes hold types with a name and colour, selects many seats at once, and holds or releases them.
4. **No lone seats.** A switch per event. A choice is refused when it leaves one empty seat on its own, unless every choice of that size in that gap would.
5. **Box office.** Clicking a seat shows who has it. The organiser can open the order, give a seat away free, or move the buyer to another seat.

Free orders also get the ticket email that paid ones get.

## Limits, on purpose

- Standing zones keep one ticket each; levels are for chairs.
- A mixed order gets no group discount and isn't split per attendee.
- Ticket-first checkout sells one ticket type per order, on any seat whose level includes it.
- Moving a buyer changes the seat only. No money moves; upgrades that charge the difference are a later phase.

## Data

`events.metadata.seating` gains:

| Key | Shape |
| --- | --- |
| `levels` | `[{ id, name, color, ticketIds: [] }]`, `color` is a hex string |
| `holds` | `[{ id, name, color }]` |
| `noSingles` | boolean |

Paint lives in a table, because a 13,000-seat map would bloat the event row that every page loads:

`events.event_seat_levels (event_id, section_id, row_label null, seat_id null, level_id)`. Both nulls means the whole section; `row_label` alone means the row. `public_event_seat_map` returns it as `paint: [{ sectionId, rowLabel, seatId, levelId }]`.

`events.seat_assignments.hold_id` names the hold on a `blocked` seat; null is a plain hold.

A mixed order is **one** `event_orders` row, so it has one QR code and one refund:

- `ticket_name` reads "2 × Adult, 1 × Child"; `ticket_price` is the average; `quantity` is every seat.
- `metadata.lines = [{ ticketId, name, qty, price, unit }]`, where `unit` is the price after early bird. Single-ticket orders have no `lines` and keep `metadata.tierId`.
- Each `seat_assignments` row carries its own `ticket_id` and `price`.
- Stock, releases and `ticketSold` are counted per line, the way bundles already do it.

Read lines through `orderLines(order)` in `lib/orders/lines.js`; it answers for single-ticket orders too.

## Functions

All are `security definer`. The organiser ones call `require_project_access`.

| Function | Does |
| --- | --- |
| `paint_seats(p_event, p_level, p_sections uuid[], p_rows jsonb, p_seats uuid[])` | Paints, clearing finer paint underneath. A null level clears. |
| `hold_off_sale(p_event, p_seats uuid[], p_hold)` | Holds free seats and renames existing holds. Skips sold seats and ones in a checkout. Returns `held`, `skipped`. |
| `release_from_hold(p_event, p_seats uuid[])` | Puts held seats back on sale. Never touches a sale. |
| `give_seats(p_event, p_seats uuid[], p_name, p_email, p_ticket_id, p_note)` | A free order for those seats, taking them off hold first. |
| `move_seat(p_assignment, p_seat)` | Moves one buyer in one step. Returns `ok`, `taken` or `unavailable`. |
| `event_row_state(p_event, p_seats uuid[], p_token)` | Service role only: the rows around a choice, for the lone seat check. |
| `resolve_lines_discount(p_event_id, p_code, p_lines, p_addon_unit)` | A code on a mixed order. It counts only the lines whose ticket accepts it. |

## Money rules

- The browser sends which ticket each seat uses (`seatTickets`), never a price. `priceCheckout` checks that the seat's level offers that ticket.
- Access codes, order limits, stock and releases are checked for every line, in the route and again in `buy_ticket` under its lock.
- Checkout refuses a lone seat too, so the switch can't be skipped from the browser.

## Testing

Unit tests for the pure rules, SQL checks on the full schema, and browser journeys on the local setup (`D:\geiger-work\events-local`): a mixed order paid end to end, painting on a large map, holding many seats, giving and moving a seat, and a refused lone seat.
