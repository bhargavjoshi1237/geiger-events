# Map polish: seat sales map, seat notes and views, editor tools

Approved 2026-12-23. Phase 3 of the Ticketmaster comparison, after `2026-12-23-seat-selling-design.md`.

## Seat sales map

The event's **Orders & Attendees** tab gets a **List / Seat map** switch. The tab shows only totals today, so List is new there: the same table the main Orders screen uses, limited to the event. The main **Orders** screen gets the same switch when it is filtered to one event that has a seat map.

- Seats are coloured by ticket or price level, with a second view by status: sold, given away, held, open.
- The key beside the map gives each ticket's seats sold, seats left and money. Money is what the seats were sold for (`seat_assignments.price`), and says so, because an order's total can also hold add-ons and discounts.
- Clicking a sold seat opens its order in the drawer the list uses. Search and the status filter dim the seats that don't match.
- Standing zones show sold out of capacity as text on the zone.

Both screens share one table and one map component, in `components/internal/screens/orders/`.

## Notes and views

| Where | Field | Shown to buyers |
| --- | --- | --- |
| `events.seats.note` | Up to 120 characters, such as "Pillar on the left" | On the seat's hover label, beside the chosen seat, and in the checkout summary |
| `events.seat_map_sections.view_url`, `view_path` | One photo taken from the section | "View from here" beside the section's name in the picker, opening full size |

`public_event_seat_map` returns both. A note works on any chair; a restricted-view chair with a note shows "Restricted view: Pillar on the left". Photos use the venue image upload the floor plan already uses, and replacing or removing one deletes the old file.

## Editor tools

- **Undo and redo**, with Ctrl+Z and Ctrl+Shift+Z, for moving, resizing, turning, renaming, layout changes, chair types, notes, adding, duplicating and deleting. Each step is saved as it happens, so undo saves the earlier state the same way. A step that can't be undone because a seat has since sold says so and stays.
- **Duplicate** a section with its layout, chair types and notes, set beside the original under the next name ("Section A" gives "Section B").
- **Select several**: Shift+click or a drawn box, for sections (move, turn, duplicate, delete together) and for chairs (type, note, remove). Several sections turn around the middle of the group. A removed chair stays in the database as inactive: buyers, the box office and the sales map all leave a gap there, the chairs around it keep their labels, and it can be put back. Keeping a chair back but visible is what the House type is for.
- **Uneven rows**: `layout.rowCounts`, one number per row, edited as a list with "same for all rows" as the default. Rows sit centred. `generateSeats` lays them out, and `planSectionSeats` keeps existing chairs in place when a count changes, so sold seats never move to another label.

Two fixes in the same screen: deleting a whole seat map says which events use it and asks first, and the aisles box keeps its comma while typing.

## Data

One migration adds the three columns, returns them from `public_event_seat_map`, and lets `save_section_seats` carry each chair's type and note, so undo and duplicate restore everything in one save. It ended up as a new function, `put_sections`, which sets sections to an exact state in one transaction. A trigger refuses to remove a chair that is sold, given away or held.

## Testing

Unit tests for uneven rows, duplicate naming and the undo stack; database checks for the new columns; browser journeys for the sales map on both screens, a note and photo reaching the buyer, and undoing each kind of edit.
