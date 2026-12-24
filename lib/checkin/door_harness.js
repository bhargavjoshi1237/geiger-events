import { harnessPath, openHarness } from "../analytics/sql_harness.js";

export { harnessPath };

// Test helper: the reports' SQL harness with a project's check-in settings, staff codes and guests on top.
export async function openDoor() {
  const h = await openHarness();
  const settings = (config) =>
    h.db.query("insert into events.checkin_settings (project_id, config) values ($1, $2) on conflict (project_id) do update set config = excluded.config", [h.PROJECT, JSON.stringify(config)]);
  let codes = 1000000000;
  const role = async (type, permissions = {}) => {
    const code = String((codes += 1));
    await h.db.query("insert into events.checkin_staff_roles (project_id, name, type, permissions, access_code, active) values ($1, $2, $3, $4, $5, true)", [
      h.PROJECT, `${type} role`, type, JSON.stringify({ canScan: true, canSell: false, canOverride: false, gates: [], zones: [], ...permissions }), code,
    ]);
    return code;
  };
  const guest = async (event_id, fields = {}) =>
    (await h.one("insert into events.registrations (event_id, project_id, name, email, status, party_size) values ($1, $2, $3, $4, $5, $6) returning id", [
      event_id, h.PROJECT, fields.name || "Guest", fields.email || "", fields.status || "Confirmed", fields.party || 1,
    ])).id;
  const moved = async (event_id, order) => {
    const next = (await h.one("update events.event_orders set id = gen_random_uuid(), metadata = metadata || jsonb_build_object('transferredFrom', $1::text) where id = $1 returning id", [order])).id;
    await h.db.query("insert into events.ticket_transfers (order_id, old_order_id, event_id, project_id, from_name, from_email, to_name, to_email, status) values ($1, $2, $3, $4, 'Ana', 'ana@example.test', 'Bo', 'bo@example.test', 'Completed')", [next, order, event_id, h.PROJECT]);
    return next;
  };
  const admit = (event, code, args = {}) =>
    h.call(null, "checkin_admit", {
      p_event: event, p_code: code, p_registration: args.guest || null, p_order: args.order || null, p_name: "", p_ticket_code: null, p_gate: args.gate || null, p_zone: args.zone || null,
      p_session: args.session || null, p_method: args.method || "qr", p_staff: null, p_client_id: args.client || null, p_device: null, p_scanned_at: null, p_override_reason: null,
    });
  return { ...h, settings, role, guest, moved, admit };
}
