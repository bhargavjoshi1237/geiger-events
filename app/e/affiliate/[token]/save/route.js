import { affiliateById, affiliatePage, saveAffiliate } from "@/lib/conference/affiliate_server";
import { withLink } from "@/lib/conference/links";

// POST from an affiliate's own page: { accept: true } or { payTo: "…" }.
export async function POST(request, { params }) {
  return withLink("affiliate", request, params, async ({ sb, link, body }) => {
    const affiliate = await affiliateById(sb, link.subject_id);
    if (!affiliate) return { error: "The organizer has removed this page.", status: 404 };
    await saveAffiliate(sb, affiliate, body || {});
    return { view: (await affiliatePage(sb, link, request)).view };
  });
}
