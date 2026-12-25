import QRCode from "qrcode";

import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// The check-in code in a guest's email when they have no order. Like a ticket's QR, the id itself is the proof of the booking.
export async function GET(_request, { params }) {
  const { id } = await params;
  const sb = adminClient();
  if (!UUID_RE.test(String(id || "")) || !sb) return new Response("Not found", { status: 404 });
  const { data, error } = await sb.from("registrations").select("id,status").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) {
    console.error("[registration.qr]", error.message);
    return new Response("Try again", { status: 503 });
  }
  if (!data || !["Confirmed", "Checked-in"].includes(data.status)) return new Response("Not found", { status: 404 });
  const png = await QRCode.toBuffer(data.id, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 480 });
  return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
}
