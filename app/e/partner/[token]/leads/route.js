import { isId, withLink } from "@/lib/conference/links";
import { partnerById, partnerLeads, scanLead, setLeadNote } from "@/lib/conference/partner_server";

// POST { action: "scan", eventId, code } | { action: "note", id, note } | { action: "list" }: the people who visited a stand.
export async function POST(request, { params }) {
  // Scanning is quick work, and eight-character codes must not be guessable: 200 tries per ten minutes for one stand.
  return withLink("partner", request, params, async ({ sb, link, body }) => {
    const partner = await partnerById(sb, link.subject_id);
    if (!partner) return { error: "The organizer has removed this page.", status: 404 };
    if (body.action === "scan") return isId(body.eventId) ? scanLead(sb, partner, body.eventId, body.code) : { error: "Choose the event first." };
    if (body.action === "note") return isId(body.id) ? setLeadNote(sb, partner.id, body.id, body.note) : { error: "That lead wasn't found.", status: 404 };
    return { leads: await partnerLeads(sb, partner.id) };
  }, { limit: 200 });
}
