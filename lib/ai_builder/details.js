// One line of a change, as a label and a value for its card. Lines are saved as plain text, so older chats read the same way.

const COLOUR = /^#[0-9a-f]{6}$/i;
const TICKET = /^(.+?): ([^:]+?), (sold in releases|unlimited|\d+ tickets?)(?:, (.+))?$/;
const TIMED = /^(\d{1,2}:\d{2}) (.+)$/;
const WIDE = 46;

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function amount(text) {
  if (text === "unlimited") return "No limit";
  if (text === "sold in releases") return "In releases";
  return parseInt(text, 10).toLocaleString("en-US");
}

function split(line, section) {
  if (line.startsWith("Removed ")) return [line.slice(8), "Removed"];
  const ticket = section === "tickets" && line.match(TICKET);
  if (ticket) return [ticket[1], [capital(ticket[2]), amount(ticket[3]), ticket[4]].filter(Boolean).join(" · ")];
  const timed = section === "schedule" && line.match(TIMED);
  if (timed) return [timed[1], timed[2]];
  const at = line.indexOf(": ");
  if (at > 0) return [line.slice(0, at), line.slice(at + 2)];
  const comma = section === "guests" ? line.indexOf(", ") : -1;
  return comma > 0 ? [line.slice(0, comma), line.slice(comma + 2)] : ["", line];
}

// `wide` values go under their label instead of beside it.
export function detailRow(text, section) {
  const [label, value] = split(String(text ?? ""), section);
  return { label, value, colour: COLOUR.test(value) ? value : "", wide: Boolean(label) && label.length + value.length > WIDE };
}
