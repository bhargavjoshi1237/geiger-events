"use client";

import { useEffect, useState } from "react";

import { useProject } from "@/context/project-context";
import { getSetting } from "@/lib/supabase/ticketing_settings";

// The currency this project prices in: the one chosen under Multi-currency, else US dollars. An event can still choose its own.
export function useProjectCurrency() {
  const { projectId } = useProject();
  const [code, setCode] = useState("usd");
  useEffect(() => {
    let alive = true;
    getSetting(projectId, "currency").then((res) => {
      if (alive) setCode(String(res?.config?.base || "usd").toLowerCase());
    });
    return () => {
      alive = false;
    };
  }, [projectId]);
  return code;
}

// What one event sells in: its own currency, else the project's.
export function useEventCurrency(event) {
  const base = useProjectCurrency();
  return String(event?.payments?.currency || base).toLowerCase();
}
