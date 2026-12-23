import type { Seat } from "@/types/portal";

export type SeatRow = { row: string; seats: string; count: number };
export type SeatSection = { section: string; rows: SeatRow[] };

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const follows = (a: string, b: string) => /^\d+$/.test(a) && /^\d+$/.test(b) && Number(b) === Number(a) + 1;

// "12, 13" stays a list; three or more in a run read as "12–15", so a group's seats fit on a small phone.
function seatRuns(labels: string[]): string {
  const sorted = [...labels].sort(natural);
  const out: string[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = start;
    while (end + 1 < sorted.length && follows(sorted[end], sorted[end + 1])) end += 1;
    if (end - start >= 2) out.push(`${sorted[start]}–${sorted[end]}`);
    else out.push(...sorted.slice(start, end + 1));
    start = end + 1;
  }
  return out.join(", ");
}

// An order's seats grouped by section, then row, both in natural order (Row 2 before Row 10).
export function seatSections(seats: Seat[] | undefined): SeatSection[] {
  const sections = new Map<string, Map<string, string[]>>();
  for (const { section, row, seat } of seats ?? []) {
    if (!section && !row && !seat) continue;
    const rows = sections.get(section) ?? new Map<string, string[]>();
    sections.set(section, rows);
    rows.set(row, [...(rows.get(row) ?? []), ...(seat ? [seat] : [])]);
  }
  return [...sections]
    .sort(([a], [b]) => natural(a, b))
    .map(([section, rows]) => ({
      section,
      rows: [...rows]
        .sort(([a], [b]) => natural(a, b))
        .map(([row, labels]) => ({ row, seats: seatRuns(labels), count: labels.length })),
    }));
}

// The server's one-line label with each row of seats on its own line.
export function seatLines(label: string): string {
  return label.split("; ").join("\n");
}
