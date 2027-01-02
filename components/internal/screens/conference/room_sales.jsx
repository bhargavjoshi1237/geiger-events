"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Loader2, Receipt } from "lucide-react";

import { fromMinorUnits } from "@geiger/pay";
import { Button, LogoLoading } from "@geiger/ui";
import { EmptyState, LoadError, SearchInput, StatGrid } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { daysText, keptOf, purchaseState, untilText } from "@/lib/live/room_sales";
import { callJson } from "@/lib/messaging/post_json";
import { moneyText, moneyTotals } from "@/lib/orders/money";
import { listRoomSales } from "@/lib/supabase/rooms";

const SHOWN = 100;
const paid = (p) => moneyText(fromMinorUnits(Number(p.amount_minor), p.currency), p.currency);
const back = (p) => fromMinorUnits(Number(p.refunded_minor), p.currency);
const bought = (p) => (p.kind === "rent" ? `Rented for ${daysText(p.rent_days)}` : "Bought");

const CSV = [
  { header: "Name", value: (p) => p.buyer_name },
  { header: "Email", value: (p) => p.buyer_email },
  { header: "Sold as", value: bought },
  { header: "Paid", value: (p) => fromMinorUnits(Number(p.amount_minor), p.currency) },
  { header: "Tax included", value: (p) => fromMinorUnits(Number(p.tax_minor), p.currency) },
  { header: "Refunded", value: back },
  { header: "Currency", value: (p) => p.currency.toUpperCase() },
  { header: "Status", value: (p) => purchaseState(p) },
  { header: "Paid at", value: (p) => p.paid_at },
  { header: "Watch until", value: (p) => p.expires_at },
  { header: "Payment", value: (p) => p.stripe_payment_intent_id },
];

// Everyone who bought or rented one room or recording, what it earned, and refunds.
export function RoomSales({ record }) {
  const [sales, setSales] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    let alive = true;
    listRoomSales(record.id).then((rows) => {
      if (!alive) return;
      setFailed(!rows);
      setSales(rows || []);
    });
    return () => {
      alive = false;
    };
  }, [record.id, attempt]);
  const reload = () => {
    setSales(null);
    setAttempt((n) => n + 1);
  };
  if (!sales) return <div className="py-6"><LogoLoading size={36} label="Loading sales" /></div>;
  if (failed) return <LoadError what="these sales" onRetry={reload} />;
  if (!sales.length) return <EmptyState icon={Receipt} title="No sales yet" description="Turn on One-time purchase or Rental under Access. People then buy it on the event's Watch page and show up here." />;

  const refund = async (p) => {
    const left = moneyText(fromMinorUnits(Number(p.amount_minor) - Number(p.refunded_minor), p.currency), p.currency);
    if (!(await confirm({ title: `Refund ${left} to ${p.buyer_name || p.buyer_email || "this buyer"}?`, description: "The money goes back to the card they paid with, and this closes for them. They get an email.", action: "Refund", destructive: true }))) return;
    setBusy(p.id);
    const res = await callJson("/api/conference/room-sales", { body: { id: p.id, action: "refund" } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    toast.success("Refunded.");
    reload();
  };
  const used = sales.filter((p) => p.status !== "returned");
  const q = search.trim().toLowerCase();
  const found = q ? sales.filter((p) => `${p.buyer_name} ${p.buyer_email}`.toLowerCase().includes(q)) : sales;
  return (
    <div className="space-y-4">
      <StatGrid
        columns={3}
        stats={[
          { label: "Earned", value: moneyTotals(used, keptOf, sales[0].currency) },
          { label: "Bought", value: String(used.filter((p) => p.kind === "buy").length) },
          { label: "Rented", value: String(used.filter((p) => p.kind === "rent").length) },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-56"><SearchInput value={search} onChange={setSearch} placeholder="Search buyers…" /></div>
        <Button variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground" onClick={() => downloadCsv(CSV, sales, "room-sales.csv")}>
          <Download className="h-4 w-4" /> Download CSV
        </Button>
      </div>
      <p className="text-xs text-text-secondary">Earned is after refunds and includes tax. These sales aren&apos;t part of Orders or the sales reports.{found.length > SHOWN ? ` Showing the first ${SHOWN} of ${found.length}.` : ""}</p>
      {found.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
          {found.slice(0, SHOWN).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-sm font-medium text-foreground">{p.buyer_name || p.buyer_email || "Removed buyer"}</p>
                <p className="text-xs text-text-secondary">{[p.buyer_name && p.buyer_email, bought(p), p.status === "paid" && p.expires_at && `until ${untilText(p.expires_at)}`].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="text-right">
                <p className="text-sm tabular-nums text-foreground">{paid(p)}</p>
                <p className="text-xs text-text-secondary">{[purchaseState(p), p.status === "paid" && back(p) > 0 && `${moneyText(back(p), p.currency)} back`].filter(Boolean).join(" · ")}</p>
              </div>
              {p.status === "paid" ? <Button variant="ghost" className="h-11 text-text-secondary sm:h-9" disabled={Boolean(busy)} onClick={() => refund(p)}>{busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Refund</Button> : null}
            </li>
          ))}
        </ul>
      ) : <p className="py-4 text-sm text-text-secondary">Nobody matches that search.</p>}
      {dialog}
    </div>
  );
}
