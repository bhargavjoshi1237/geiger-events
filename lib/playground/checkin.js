// The demo's door: the same answers as events.checkin_board, checkin_lookup and checkin_admit_member, from the seeded guests.

const size = (r) => Number(r.party_size) || 1;
const code = (id) => String(id).replace(/-/g, "").slice(0, 8).toUpperCase();
const holds = (r) => ["Confirmed", "Checked-in"].includes(r.status);
const guests = (db, eventId) => db.table("registrations").filter((r) => r.event_id === eventId && !r.deleted_at);
const isIn = (r) => r.status === "Checked-in";

const SORTS = {
  "name-asc": (a, b) => a.name.localeCompare(b.name),
  "name-desc": (a, b) => b.name.localeCompare(a.name),
  "party-desc": (a, b) => size(b) - size(a),
  recent: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
};

export const checkinHandlers = {
  checkin_board: ({ db }) => ({
    at: new Date().toISOString(),
    events: db.table("events").filter((e) => !e.deleted_at).map((e) => {
      const list = guests(db, e.id);
      const sum = (rows) => rows.reduce((n, r) => n + size(r), 0);
      const came = sum(list.filter(isIn));
      return { id: e.id, expected: sum(list.filter(holds)), came, arrived: came, inside: came, gates: [], sessions: [] };
    }),
  }),
  checkin_lookup: ({ db, args }) => {
    const q = String(args.p_query || "").trim().toLowerCase();
    const found = guests(db, args.p_event).filter(
      (r) =>
        (!q || r.name.toLowerCase().includes(q) || String(r.email || "").toLowerCase().includes(q) || code(r.id).toLowerCase() === q) &&
        (args.p_status === "all" || r.status === args.p_status) &&
        (args.p_filter === "all" || isIn(r) === (args.p_filter === "in")),
    );
    const from = args.p_offset || 0;
    return {
      total: found.length,
      checkId: false,
      rows: found.sort(SORTS[args.p_sort] || SORTS["name-asc"]).slice(from, from + args.p_limit).map((r) => ({
        kind: "registration", registrationId: r.id, orderId: null, name: r.name, email: r.email || "", ticketCode: code(r.id), ticketName: "", partySize: size(r), status: r.status, admissible: holds(r), checkedIn: isIn(r), seats: [],
      })),
    };
  },
  checkin_admit_member: ({ db, args }) => {
    const guest = db.table("registrations").find((r) => r.id === args.p_registration);
    if (!guest || !holds(guest)) return { ok: false, blocked: true, reason: "not_admissible" };
    if (isIn(guest)) return { ok: false, already: true };
    guest.status = "Checked-in";
    return { ok: true };
  },
};
