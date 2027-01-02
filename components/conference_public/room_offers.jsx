"use client";

import React from "react";
import { Loader2 } from "lucide-react";

import { Button, cn } from "@geiger/ui";
import { daysText } from "@/lib/live/room_sales";
import { outline } from "./parts";

// What one room or film costs on its own. Both prices are what the card is charged. `busy` is the kind being opened, `disabled` any other wait.
export function RoomOffers({ sale, busy = "", disabled = false, onPay }) {
  const { buy, rent } = sale || {};
  if (!buy && !rent) return <p className="text-xs text-text-secondary">Not for sale right now</p>;
  const size = "h-11 sm:h-9";
  const offer = (kind, label, o, second) => (
    <Button variant={second ? "outline" : "default"} className={cn(size, second && outline)} disabled={disabled || Boolean(busy)} onClick={() => onPay(kind)}>
      {busy === kind ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {label} · {o.price}
    </Button>
  );
  const taxes = [...new Set([buy?.tax, rent?.tax].filter(Boolean))];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {rent ? offer("rent", `Rent For ${daysText(rent.days).replace("day", "Day")}`, rent, Boolean(buy)) : null}
        {buy ? offer("buy", "Buy", buy, false) : null}
      </div>
      {taxes.length ? <p className="text-xs text-text-tertiary">{taxes.length === 1 && !(buy && rent && !(buy.tax && rent.tax)) ? `Includes ${taxes[0]} tax` : "Tax included"}</p> : null}
    </div>
  );
}
