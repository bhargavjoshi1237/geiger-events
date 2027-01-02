"use client";

import { useEffect, useState } from "react";

import { createClient } from "./client";
import { isSupabaseConfigured, NOT_SET_UP } from "./events";

let ready = false;

// Whether the automatic guest emails exist in this database. Their update can be applied later than the rest.
export async function guestEmailsReady() {
  if (ready) return true;
  if (!isSupabaseConfigured()) return false;
  const { error } = await createClient().from("guest_emails").select("id").limit(1);
  if (error && !NOT_SET_UP.includes(error.code)) console.error("[guest_emails.ready]", error.message);
  ready = !error;
  return ready;
}

// true, false, or null while it's being looked up.
export function useGuestEmails() {
  const [state, setState] = useState(ready || null);
  useEffect(() => {
    let alive = true;
    guestEmailsReady().then((value) => alive && setState(value)).catch(() => alive && setState(false));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
