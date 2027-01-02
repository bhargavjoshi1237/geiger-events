import { savePhoto } from "@/lib/conference/files";
import { partnerInput } from "@/lib/conference/input";
import { withLink } from "@/lib/conference/links";
import { partnerById, partnerPage, savePartner } from "@/lib/conference/partner_server";

// POST from a partner's own page: { fields: {…} } or a logo as form data.
export async function POST(request, { params }) {
  return withLink("partner", request, params, async ({ sb, link, body }) => {
    const partner = await partnerById(sb, link.subject_id);
    if (!partner) return { error: "The organizer has removed this page.", status: 404 };
    if (typeof body.get === "function") {
      const logo = await savePhoto(sb, partner, body.get("photo"));
      if (logo.error) return logo;
      await savePartner(sb, partner, {}, { cover_url: logo.url });
    } else {
      const fields = partnerInput(body.fields);
      if (!Object.keys(fields).length) return { error: "There's nothing to save." };
      await savePartner(sb, partner, fields);
    }
    return { view: (await partnerPage(sb, link)).view };
  });
}
