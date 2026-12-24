import { seatedSales, seatlessProblem, soldOnMap, ticketPlaces } from "@/lib/seating/zones";
import { mapSections, soldSeatRows } from "@/lib/supabase/held_inventory";

const NUMBERED = "This ticket has numbered seats, which can't be picked here. Sell it from the event's own page.";

// Why each of these tickets can't be sold at the door because of the seat map: { [ticketId]: reason }. Null when the map can't be read.
export async function placeProblems(event, lines) {
  const onMap = lines.filter((line) => line.ticketId != null && soldOnMap(event, { id: line.ticketId }));
  if (!onMap.length) return {};
  const { seatMapId, sectionTiers } = event.seating;
  const sections = await mapSections(seatMapId);
  if (!sections) return null;
  const problems = {};
  for (const line of onMap) {
    const id = String(line.ticketId);
    // On the map without a standing zone means chairs, whether a section or a price level sells them.
    if (!ticketPlaces(sections, sectionTiers, id).standing.length) {
      problems[id] = NUMBERED;
      continue;
    }
    const rows = await soldSeatRows(event.id, id);
    if (!rows) return null;
    const problem = seatlessProblem({ sections, sectionTiers, lines: [line], ticketSold: event.ticketSold, seatedByTicket: { [id]: seatedSales(rows) }, bundle: true });
    if (problem) problems[id] = problem;
  }
  return problems;
}
