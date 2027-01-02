"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { getRegistrationAnswers } from "./guest_answers";
import { normalizeRegistration } from "./registrations";

// What one guest answered each time they registered: registration id -> { form, attendees }. Null when it can't be read.
export async function getGuestAnswers(registrationIds) {
  if (!registrationIds?.length || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().from("registrations").select("*").in("id", registrationIds);
    if (error) {
      console.error("[contacts.answers]", error.message);
      return null;
    }
    const answers = await Promise.all((data || []).map(async (row) => [row.id, await getRegistrationAnswers(normalizeRegistration(row))]));
    return answers.every(([, a]) => a) ? new Map(answers) : null;
  } catch (e) {
    console.error("[contacts.answers]", e);
    return null;
  }
}
