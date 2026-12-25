// Turns seats into the one line every ticket, email and scanner shows: "Sec A · Row F · Seats 12, 13".

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

// `seats` are { section, row, seat }; seats sharing a row are grouped, and rows are joined with "; ".
export function seatSummary(seats) {
  const rows = new Map();
  for (const s of seats || []) {
    if (!s) continue;
    const key = `${s.section ?? ""}|${s.row ?? ""}`;
    if (!rows.has(key)) rows.set(key, { section: s.section, row: s.row, seats: [] });
    if (s.seat) rows.get(key).seats.push(String(s.seat));
  }
  return [...rows.values()]
    .sort((a, b) => natural(a.section ?? "", b.section ?? "") || natural(a.row ?? "", b.row ?? ""))
    .map((r) =>
      [
        r.section ? `Sec ${r.section}` : "",
        r.row ? `Row ${r.row}` : "",
        r.seats.length ? `Seat${r.seats.length > 1 ? "s" : ""} ${r.seats.sort(natural).join(", ")}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .filter(Boolean)
    .join("; ");
}

// "105" reads as "Sec 105"; a section with a name of its own, like "West 1", already says what it is.
export function sectionTitle(name) {
  const text = String(name ?? "").trim() || "Section";
  return /^\d/.test(text) || text.length < 3 ? `Sec ${text}` : text;
}
