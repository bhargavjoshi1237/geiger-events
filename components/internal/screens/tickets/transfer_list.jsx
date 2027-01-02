"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Repeat } from "lucide-react";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";

import { EmptyState, LoadError, SectionCard, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { answerRequest } from "@/lib/supabase/order_answers";
import { listTransfers } from "@/lib/supabase/ticket_transfers";

import { currency, formatDate } from "./constants";

const STATUS = {
  "Awaiting payment": { label: "Fee not paid yet", variant: "neutral", dotClass: "bg-zinc-400" },
  Offered: { label: "Not accepted yet", variant: "neutral", dotClass: "bg-zinc-400" },
  Pending: { label: "Waiting for you", variant: "warning", dotClass: "bg-amber-400" },
  Completed: { label: "Completed", variant: "success", dotClass: "bg-emerald-400" },
  Declined: { label: "Declined", variant: "danger", dotClass: "bg-red-400" },
  Cancelled: { label: "Cancelled", variant: "neutral", dotClass: "bg-zinc-400" },
  Expired: { label: "Expired", variant: "neutral", dotClass: "bg-zinc-400" },
};

// Every transfer buyers have started, with an answer for the ones that wait for the organiser.
export function TransferList() {
  const { projectId } = useProject();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [answering, setAnswering] = useState("");
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listTransfers(projectId).then((res) => {
      if (!alive) return;
      setRows(res ?? []);
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const answer = async (row, approve) => {
    setAnswering(row.id);
    const res = await answerRequest("transfer", row.id, approve);
    setAnswering("");
    if (!res.ok) {
      toast.error(res.error || "Couldn't save your answer. Try again.");
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status: approve ? "Completed" : "Declined" } : r)));
    toast.success(approve ? `${row.toName || row.toEmail} now has the ticket.` : "Transfer declined.");
  };

  if (loadFailed) return <LoadError what="your transfers" onRetry={retryLoad} />;
  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <LogoLoading size={40} label="Loading transfers" />
      </div>
    );
  }
  if (!rows.length) return <EmptyState icon={Repeat} title="No transfers yet" description="When a buyer hands their ticket to someone else, it's listed here." />;

  return (
    <SectionCard bare>
      <div className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 basis-60">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-foreground">
                  {r.fromName || r.fromEmail} to {r.toName || r.toEmail}
                </span>
                <StatusPill status={r.status} map={STATUS} />
              </div>
              <p className="mt-0.5 truncate text-xs text-text-secondary">
                {[r.eventName, r.toEmail, r.fee > 0 ? `${currency(r.fee, r.currency)} fee` : "", formatDate(r.createdAt)].filter(Boolean).join(" · ")}
              </p>
              {r.feeDue ? <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">The fee hasn&apos;t gone back to the buyer yet. We keep trying; check that your Stripe balance covers it.</p> : null}
            </div>
            {r.status === "Pending" ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="outline" disabled={Boolean(answering)} onClick={() => answer(r, false)}>
                  Decline
                </Button>
                <Button size="sm" disabled={Boolean(answering)} onClick={() => answer(r, true)}>
                  {answering === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Approve
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
