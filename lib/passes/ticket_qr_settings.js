// Server-only: a project's QR Tickets look (events.checkin_settings.config.qrTickets) for the routes that draw a ticket's code.

import { adminClient } from "@/lib/supabase/admin";
import { qrLook } from "./qr_look";

export async function getQrTicketsConfig(projectId) {
  const sb = projectId ? adminClient() : null;
  if (!sb) return qrLook();
  try {
    const { data, error } = await sb
      .from("checkin_settings")
      .select("config")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) console.error("[ticket_qr_settings]", error.message);
    return qrLook(data?.config?.qrTickets);
  } catch (e) {
    console.error("[ticket_qr_settings]", e);
    return qrLook();
  }
}
