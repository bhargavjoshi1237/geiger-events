"use client";

import { offerStatus } from "@/lib/orders/buyer_terms";
import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";

// Reads of events.ticket_transfers. Only the server writes them.
export async function listTransfers(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() =>
      sb.from("ticket_transfers").select("*, event:events(name)").eq("project_id", projectId).eq("kind", "transfer").order("created_at", { ascending: false }).order("id"),
    );
    if (error) {
      console.error("[transfers.list]", error.message);
      return null;
    }
    return data.map((row) => ({
      id: row.id,
      eventName: row.event?.name || "",
      fromName: row.from_name,
      fromEmail: row.from_email,
      toName: row.to_name,
      toEmail: row.to_email,
      fee: Number(row.fee) || 0,
      currency: row.currency,
      status: offerStatus(row),
      // The buyer paid the fee, the transfer didn't happen, and Stripe hasn't sent the fee back.
      feeDue: Boolean(row.fee_intent_id) && !row.fee_refunded_at && ["Declined", "Cancelled", "Expired"].includes(row.status),
      createdAt: row.created_at,
    }));
  } catch (e) {
    console.error("[transfers.list]", e);
    return null;
  }
}
