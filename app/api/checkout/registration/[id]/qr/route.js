import { ticketQrPng } from "@/lib/passes/ticket_qr_png";
import { getQrTicketsConfig } from "@/lib/passes/ticket_qr_settings";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// The check-in code in a guest's email when they have no order. Like a ticket's QR, the id itself is the proof of the booking.
export async function GET(_request, { params }) {
  const { id } = await params;
  const sb = adminClient();
  if (!UUID_RE.test(String(id || "")) || !sb) return new Response("Not found", { status: 404 });
  const { data, error } = await sb.from("registrations").select("id,status,project_id").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) {
    console.error("[registration.qr]", error.message);
    return new Response("Try again", { status: 503 });
  }
  if (!data || !["Confirmed", "Checked-in"].includes(data.status)) return new Response("Not found", { status: 404 });
  try {
    const png = await ticketQrPng(data.id, await getQrTicketsConfig(data.project_id));
    return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    console.error("[registration.qr]", e);
    return new Response("Try again", { status: 500 });
  }
}
