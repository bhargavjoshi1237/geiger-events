import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { useSession } from "@/state/session";

type Pack = { live: boolean; now: number; first: number; stepMs: number; codes: string[] };
type Held = Pack & { ahead: number };

// New codes are fetched while half an hour is left, and a failed try waits ten seconds.
const REFILL_AT = 60;
const RETRY_MS = 10_000;

const indexAt = (pack: Held, at: number) => Math.floor((at + pack.ahead) / pack.stepMs) - pack.first;

// A ticket's code for this moment: the order id while codes don't refresh, null while a refreshing one is loading or has run out.
export function useTicketCode(orderId: string, live: boolean): string | null {
  const { token } = useSession();
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    if (!live || !token) return;
    let alive = true;
    let pack: Held | null = null;
    let tried = 0;
    const show = () => {
      if (pack) setCode(pack.live ? (pack.codes[indexAt(pack, Date.now())] ?? null) : orderId);
    };
    const load = async () => {
      tried = Date.now();
      const res = await api<Pack>(`/api/portal/ticket/${orderId}/codes`, { token });
      if (!alive || !res.ok) return;
      pack = { ...res.data, ahead: res.data.live ? res.data.now - Date.now() : 0 };
      show();
    };
    const timer = setInterval(() => {
      show();
      const at = Date.now();
      const low = !pack || (pack.live && pack.codes.length - indexAt(pack, at) - 1 < REFILL_AT);
      if (low && at - tried > RETRY_MS) void load();
    }, 1000);
    void load();
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [orderId, live, token]);

  return live ? code : orderId;
}
