"use client";

import React, { useEffect, useState } from "react";
import { WalletCards } from "lucide-react";

import { Button } from "@geiger/ui/button";

const WALLETS = [
  { key: "apple", label: "Apple Wallet" },
  { key: "google", label: "Google Wallet" },
];

// Saves a ticket to the buyer's phone. Shows only the wallets this deployment is connected to, so usually none until the keys are set.
export function WalletButtons({ orderId }) {
  const [connected, setConnected] = useState({});
  const path = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/wallet/${orderId}`;

  useEffect(() => {
    let alive = true;
    fetch(path)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => alive && setConnected(data))
      .catch((e) => console.error("[wallets]", e));
    return () => {
      alive = false;
    };
  }, [path]);

  const shown = WALLETS.filter((w) => connected[w.key]);
  if (!shown.length) return null;
  return (
    <div className="flex w-full flex-col gap-2 sm:flex-row">
      {shown.map((w) => (
        <Button key={w.key} asChild variant="outline" className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
          <a href={`${path}?for=${w.key}`}>
            <WalletCards className="h-4 w-4" /> Add to {w.label}
          </a>
        </Button>
      ))}
    </div>
  );
}
