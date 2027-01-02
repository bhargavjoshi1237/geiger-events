"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { eventMoney } from "@/lib/events/money";

// One request to the door sale route, which checks the staff code and sets every price: action is menu, sell, status or cancel.
export async function doorRequest(action, payload) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/door/sale`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    return (await res.json().catch(() => null)) || { ok: false, error: "Something went wrong. Please try again." };
  } catch {
    return { ok: false, offline: true, error: action === "sell" ? "No connection. If the sale went through, trying again won't record it twice." : "No connection. Trying again when you're back online." };
  }
}

// What this code may sell, with exact totals from the server. `error` explains why there's nothing to sell.
export function useDoorMenu({ eventId, code, online = true }) {
  const [state, setState] = useState({ menu: null, error: "" });

  const load = useCallback(
    () => doorRequest("menu", { eventId, code }).then((res) => setState((prev) => (res.ok ? { menu: res, error: "" } : { menu: res.offline ? prev.menu : null, error: res.error }))),
    [eventId, code],
  );

  useEffect(() => {
    if (online) load();
  }, [load, online]);

  const currency = state.menu?.currency || "usd";
  const money = useMemo(() => eventMoney({ payments: { currency } }), [currency]);
  return { ...state, money, reload: load };
}

// The total the server worked out for this choice, or null when it can't be sold in that number.
export function menuTotal(ticket, slot, qty) {
  return ticket?.totals?.[String(slot?.delta || 0)]?.[qty - 1] || null;
}

export const slotsFor = (menu, ticket) => (menu?.slots || []).filter((s) => !s.ticketIds || s.ticketIds.includes(String(ticket?.id)));

export const newSaleId = () => crypto.randomUUID();
