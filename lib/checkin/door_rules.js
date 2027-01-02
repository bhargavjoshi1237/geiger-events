// The door's rules as a staff page reads them from the server's answer (events.door_setup). The server decides; this copy lets a
// device without signal refuse the same things and lets the pages show only what the code may do.

const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const has = (names, name) => (names || []).some((n) => same(n, name));

// Why this code may not scan this way or at this place, or null. `method` is qr, manual or self.
export function refusal(rules, { route = "checkin", method = "manual", gate = "", zone = "" } = {}) {
  if (!rules) return null;
  if (route === "kiosk") {
    if (!rules.kiosk?.on) return "kiosk_off";
    if (method !== "self") return null;
    return !rules.kiosk.checkin ? "kiosk_checkin_off" : rules.checkId ? "check_id" : null;
  }
  if (route === "door") return rules.door?.on ? null : "door_off";
  if (!rules.scanner?.on) return "scanner_off";
  if (method === "qr" ? !rules.scanner.qr : !rules.scanner.manual) return method === "qr" ? "qr_off" : "manual_off";
  if (!rules.scope) return null;
  if (zone) {
    if (!has(rules.scope.zones, zone)) return "zone_not_allowed";
    return gate && rules.scope.gates?.length && !has(rules.scope.gates, gate) ? "gate_not_allowed" : null;
  }
  if (!gate) return "place_needed";
  return has(rules.scope.gates, gate) ? null : "gate_not_allowed";
}

// Leaving follows the same places as coming in; how the ticket was read doesn't matter.
export const exitRefusal = (rules, place) =>
  refusal(rules && { ...rules, scanner: { on: true, qr: true, manual: true } }, { ...place, route: "checkin", method: "manual" });

// The gates and zones to offer: all of them, or the ones this code is for.
export function places(rules, gates = [], zones = []) {
  const scope = rules?.scope;
  if (!scope) return { gates, zones, limited: false };
  return { gates: gates.filter((g) => has(scope.gates, g.name)), zones: zones.filter((z) => has(scope.zones, z.name)), limited: true };
}

// How many of a cached ticket's people may enter a zone kept for some tickets, or null when the zone is open to every ticket.
export function zonePlaces(ticket, zone) {
  const key = String(zone || "").trim().toLowerCase();
  const n = key ? ticket?.places?.[key] : undefined;
  return n === undefined || n === null ? null : Number(n);
}
