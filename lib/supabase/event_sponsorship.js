"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { normalizeSponsorship } from "@/lib/events/sponsorship";
import { postJson } from "@/lib/messaging/post_json";

// The full deal configuration stays in member-only storage; metadata is public.
export async function getEventSponsorship(eventId) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient()
      .from("event_sponsorship")
      .select("spots")
      .eq("event_id", eventId)
      .maybeSingle();
    if (error) {
      console.error("[event_sponsorship.get]", error.message);
      return null;
    }
    return normalizeSponsorship(data || { spots: [] });
  } catch (error) {
    console.error("[event_sponsorship.get]", error);
    return null;
  }
}

const UNSAVED = "Couldn't save to the server.";
// A sale changed these spots after the screen was opened, and the database refused to write over it.
const REFUSED = {
  SPOT_PAID: "A sponsor paid online for that spot, so it can't be deleted. Refund them first.",
  SPOT_TAKEN: "Someone just bought that spot online, so it's full. The list is up to date again.",
};

// The RPC writes deals and their public projection in one transaction, and keeps every sponsor who paid online.
// { spots } as they are saved now, or { error } with a sentence to show, and the current spots when a sale was the reason.
export async function saveEventSponsorship(eventId, spots) {
  if (!eventId || !isSupabaseConfigured()) return { error: UNSAVED };
  try {
    const { error } = await createClient().rpc("save_event_sponsorship", {
      p_event_id: eventId,
      p_spots: normalizeSponsorship({ spots }).spots,
    });
    const refused = error && Object.keys(REFUSED).find((key) => error.message?.includes(key));
    if (error && !refused) {
      console.error("[event_sponsorship.save]", error.message);
      return { error: UNSAVED };
    }
    const current = await getEventSponsorship(eventId);
    return { ...(refused ? { error: REFUSED[refused] } : {}), spots: current?.spots ?? null };
  } catch (error) {
    console.error("[event_sponsorship.save]", error);
    return { error: UNSAVED };
  }
}

// Sends a sponsor's online payment back and opens their spot again. {} or { error }.
export const refundSponsor = (orderId) => postJson("/api/conference/sponsorships", { id: orderId, action: "refund" });
