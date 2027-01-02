import { must } from "../control/scope.js";
import { clip, longDate } from "./values.js";

// What the project has that an event can pick from: its ticket types and its speakers, read as the person. Each is a choice with the facts worth telling.

const MOST = 40;
const moment = (value) => (/^\d{4}-\d{2}-\d{2}/.test(value || "") ? [longDate(value.slice(0, 10)), value.slice(11, 16)].filter(Boolean).join(", ") : "");

// What a ticket type does to a ticket that uses it. Its codes and questions stay on the dashboard.
function typeFacts({ sales, visibility, onSaleAt, minPerOrder, maxPerOrder, refund, accessCode }) {
  const windowed = sales?.mode === "window" ? sales : {};
  const from = [moment(windowed.startAt), visibility === "scheduled" && moment(onSaleAt)].filter(Boolean);
  const until = moment(windowed.endAt);
  return [
    from.length && `on sale from ${from.join(" and ")}`,
    until && `sales end ${until}`,
    Number(minPerOrder) > 1 && `at least ${Number(minPerOrder)} per order`,
    Number(maxPerOrder) > 0 && `at most ${Number(maxPerOrder)} per order`,
    refund?.refundable ? `refunds until ${Number(refund.cutoffDays ?? 7)} days before` : "no refunds",
    visibility === "hidden" && "hidden from the page",
    accessCode?.enabled && "needs a code",
  ].filter(Boolean).join(", ");
}

const typeOf = (row) => ({ value: row.id, label: clip(row.name, 60), detail: typeFacts(row.config || {}) });
const speakerOf = (row) => ({
  value: row.id,
  label: clip(row.name, 60),
  detail: [clip(row.config?.title, 60), clip(row.config?.company, 60), row.status === "Declined" && "declined, so never shown"].filter(Boolean).join(", "),
});

export async function loadLibrary(db, projectId) {
  const read = async (table, module, columns) => must(await db.from(table).select(columns).eq("project_id", projectId).eq("module", module).is("deleted_at", null).order("name", { ascending: true }).limit(MOST), `agent.${module}`);
  const [types, speakers] = await Promise.all([read("ticketing_records", "ticket_type", "id,name,config"), read("conference_records", "speaker", "id,name,status,config")]);
  return { ticketTypes: types.map(typeOf), speakers: speakers.map(speakerOf) };
}

// A group whose choices come from the project, with those choices filled in.
export function withLibrary(group, library) {
  if (!group?.fields.some((field) => field.library)) return group;
  return { ...group, fields: group.fields.map((field) => (field.library ? { ...field, options: library?.[field.library] || [] } : field)) };
}
