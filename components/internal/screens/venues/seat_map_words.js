// The sentences the seat map screens build from sections, chairs and events.

const natural = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });
const many = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

// `word` is for a button, where every word has a capital.
export const seatsWord = (n, word = "seat") => many(n, word);
export const sectionsWord = (n, word = "section") => many(n, word);

// "Orchestra", or "3 sections".
export const nameSections = (sections) => (sections.length === 1 ? sections[0].name || "section" : sectionsWord(sections.length));

// "4 to 8, 12": three or more numbers in a row are closed up.
function closeUp(labels) {
  const parts = [];
  let run = [];
  const flush = () => {
    parts.push(...(run.length > 2 ? [`${run[0]} to ${run.at(-1)}`] : run));
    run = [];
  };
  for (const label of [...labels].sort(natural)) {
    if (run.length && !(/^\d+$/.test(label) && Number(label) === Number(run.at(-1)) + 1)) flush();
    run.push(label);
  }
  flush();
  return parts.join(", ");
}

// "Row C, seats 4 to 8; row D, seat 1", or a count when that would run on.
export function describeSeats(seats) {
  const rows = new Map();
  for (const seat of seats) rows.set(seat.rowLabel, [...(rows.get(seat.rowLabel) || []), seat.seatLabel]);
  if (rows.size > 3) return `${seatsWord(seats.length)} in ${rows.size} rows`;
  const text = [...rows]
    .sort(([a], [b]) => natural(a, b))
    .map(([row, labels]) => `${row ? `row ${row}, ` : ""}seat${labels.length === 1 ? "" : "s"} ${closeUp(labels)}`)
    .join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "Gala, Quiz and Expo", or the first five "and 3 more".
export function listNames(names, most = 5) {
  if (names.length > most) return `${names.slice(0, most).join(", ")} and ${names.length - most} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "";
}

// What deleting a whole seat map does to the events that sell from it.
export function deleteMapText(events) {
  if (!events.length) return "No event sells from it. You can't undo this.";
  const names = listNames(events.map((event) => event.name || "Untitled event"));
  return events.length === 1
    ? `${names} sells from it, and will have no seats to sell until another map is chosen. You can't undo this.`
    : `${events.length} events sell from it: ${names}. They will have no seats to sell until another map is chosen. You can't undo this.`;
}

// What deleting sections from a map does.
export function deleteSectionsText(sectionCount, seatCount) {
  const one = sectionCount === 1;
  const seats = seatCount ? `This also deletes ${one ? "its" : "their"} ${seatsWord(seatCount)}. ` : "";
  return `${seats}${one ? "It disappears" : "They disappear"} from every event that uses this map. You can undo it until you leave this page.`;
}
