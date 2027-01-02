import { certificatePdf } from "@/lib/conference/certificate_server";
import { UUID } from "@/lib/messaging/guard";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { adminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/sourcing/server";
import { normaliseCode } from "@/lib/workspace/documents/model";

// GET: the certificate behind a code as a PDF. The code is on the certificate itself, so holding it is enough.
export async function GET(request, { params }) {
  const { id, code } = await params;
  try {
    const canonical = normaliseCode(decodeURIComponent(code || ""));
    const sb = adminClient();
    if (!sb || !UUID.test(id) || !canonical) return json({ error: "No certificate with this code." }, 404);
    if (!(await allowHit(sb, `certificate:${callerKey(request)}`, 60, 600))) return json({ error: "Too many requests. Wait a few minutes and try again." }, 429);
    const pdf = await certificatePdf(id, canonical);
    if (!pdf) return json({ error: "No valid certificate with this code." }, 404);
    return new Response(pdf.bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="certificate.pdf"; filename*=UTF-8''${encodeURIComponent(pdf.name)}`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  } catch (error) {
    console.error("[conference.certificate.pdf]", error);
    return json({ error: "Couldn't make the PDF. Try again." }, 500);
  }
}
