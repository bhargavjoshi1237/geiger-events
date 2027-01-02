"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Banknote, Loader2, Send, Trash2, Undo2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { DataTable, EmptyState, Field, LoadError, ScreenHeader, SearchInput, SectionCard, StatsBar, StatusPill, Toolbar, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import { useProject } from "@/context/project-context";
import { payableLines, sumText } from "@/lib/conference/affiliate_money";
import { moneyTotals } from "@/lib/orders/money";
import { listAffiliates, listBalances } from "../lib/affiliates";
import { createPayout, listPayouts, savePayoutDetails, setPayout } from "../lib/commissions";
import { formatDate, money, PAYOUT_STATE_MAP } from "../lib/constants";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

// Payouts: a record of money the organizer sends themselves. One payout is one affiliate in one currency.
export function AffiliatePayoutsScreen() {
  const { projectId } = useProject();
  const [data, setData] = useState({ payouts: [], affiliates: [], balances: [] });
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState(null); // { line } for a new payout, { payout } to mark one as sent
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(
    () => projectId ? Promise.all([listPayouts(projectId), listAffiliates(projectId), listBalances(projectId)]).then(([payouts, affiliates, balances]) => {
      setData({ payouts: payouts ?? [], affiliates: affiliates ?? [], balances: balances ?? [] });
      setLoadFailed(!payouts || !affiliates || !balances);
      setLoading(false);
    }) : Promise.resolve(),
    [projectId, setLoadFailed],
  );
  useEffect(() => {
    load();
  }, [load, attempt]);

  const { payouts, affiliates, balances } = data;
  const people = useMemo(() => new Map(affiliates.map((a) => [a.id, a])), [affiliates]);
  const ready = useMemo(() => payableLines(balances).filter((b) => people.has(b.affiliateId)), [balances, people]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? payouts.filter((p) => [p.affiliate?.name, p.affiliate?.email, p.reference].some((v) => (v || "").toLowerCase().includes(q))) : payouts;
  }, [payouts, search]);
  const stats = [
    { label: "Ready to pay", value: sumText(ready, (b) => b.payable) },
    { label: "In drafts", value: moneyTotals(payouts.filter((p) => p.state === "draft"), (p) => p.amount) },
    { label: "Paid out", value: moneyTotals(payouts.filter((p) => p.state === "sent"), (p) => p.amount) },
    { label: "To take back after refunds", value: sumText(balances, (b) => b.owedBack) },
  ];

  const save = async () => {
    setBusy(true);
    let res;
    if (draft.line) res = await createPayout(projectId, { affiliateId: draft.line.affiliateId, currency: draft.line.currency, method: draft.method, reference: draft.reference });
    else {
      res = await savePayoutDetails(projectId, draft.payout.id, draft);
      if (!res.error) res = await setPayout(projectId, draft.payout.id, "sent", draft.email);
    }
    setBusy(false);
    if (res.error) return toast.error(res.error);
    if (draft.line) toast.success("Draft made. Send the money, then mark it as sent.");
    else if (draft.email && !res.emailed) toast.warning(`Marked as sent. ${res.emailError}`);
    else toast.success(draft.email ? "Marked as sent, and the affiliate was emailed." : "Marked as sent.");
    setDraft(null);
    load();
  };
  const change = async (payout, action, question) => {
    if (!(await confirm(question))) return;
    const res = await setPayout(projectId, payout.id, action);
    if (res.error) return toast.error(res.error);
    toast.success(action === "failed" ? "Marked as failed. Its commissions can be paid again." : "Removed.");
    load();
  };

  const columns = [
    { key: "affiliate", header: "Affiliate", render: (row) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{row.affiliate?.name || "Removed affiliate"}</p><p className="truncate text-xs text-text-secondary">{row.affiliate?.email || ""}</p></div> },
    { key: "amount", header: "Amount", align: "right", render: (row) => <span className="font-medium tabular-nums text-foreground">{money(row.amount, row.currency)}</span> },
    { key: "how", header: "How", render: (row) => <div className="min-w-0"><p className="truncate text-foreground">{row.method === "manual" ? "Not noted" : row.method}</p><p className="truncate text-xs text-text-secondary">{row.reference}</p></div> },
    { key: "state", header: "State", render: (row) => <StatusPill status={row.state} map={PAYOUT_STATE_MAP} /> },
    { key: "date", header: "Date", render: (row) => <span className="text-text-secondary">{formatDate(row.sentAt || row.createdAt)}</span> },
    {
      key: "actions", header: "", align: "right",
      render: (row) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {row.state === "draft" ? <Button size="sm" variant="ghost" onClick={() => setDraft({ payout: row, method: row.method === "manual" ? "" : row.method, reference: row.reference, email: Boolean(row.affiliate?.email) })}><Send className="mr-2 h-4 w-4" /> Mark As Sent</Button> : null}
          <ActionMenu label={`Actions for ${row.affiliate?.name || "payout"}`} items={row.state === "sent"
            ? [{ icon: Undo2, label: "Mark as failed…", onSelect: () => change(row, "failed", { title: "Did this payment fail?", description: "Its commissions go back to approved, so you can pay them again.", action: "Mark As Failed" }) }]
            : [{ icon: Trash2, label: "Remove…", variant: "destructive", onSelect: () => change(row, "removed", { title: "Remove this payout?", description: row.state === "draft" ? "Its commissions go back to approved." : "The record of the failed payment is removed.", action: "Remove", destructive: true }) }]} />
        </div>
      ),
    },
  ];

  const payTo = draft && (draft.line ? people.get(draft.line.affiliateId)?.payoutDetails?.text : draft.payout.affiliate?.payTo);
  return (
    <MainScreenWrapper>
      <ScreenHeader title="Affiliate payouts" description="Keep track of what you've paid your affiliates. You send the money yourself; Geiger records it and tells the affiliate." />
      <StatsBar stats={stats} />

      {ready.length ? (
        <SectionCard title="Ready to pay" description="Approved commission, one line per currency. Commission that was refunded after you paid it is taken off first.">
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
            {ready.map((b) => (
              <li key={`${b.affiliateId}-${b.currency}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{people.get(b.affiliateId).name}</p>
                  <p className="truncate text-xs text-text-secondary">{people.get(b.affiliateId).email}{b.owedBack > 0 ? `, after ${money(b.owedBack, b.currency)} taken back` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium tabular-nums text-foreground">{money(b.payable, b.currency)}</span>
                  <Button size="sm" variant="outline" className={outline} onClick={() => setDraft({ line: b, method: "", reference: "" })}>Make A Payout</Button>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      <Toolbar>
        <span className="text-sm text-text-secondary">Payouts</span>
        <SearchInput value={search} onChange={setSearch} placeholder="Search payouts" />
      </Toolbar>
      {loadFailed ? <LoadError what="your payouts" onRetry={retryLoad} /> : loading ? <LoadingArea /> : (
        <DataTable columns={columns} data={filtered} getRowKey={(row) => row.id} empty={<EmptyState icon={Banknote} title={payouts.length ? "No matching payouts" : "No payouts yet"} description={payouts.length ? "No payout matches that search." : "Approve commissions first. What's ready to pay then shows up here."} />} />
      )}

      <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent>
          {draft ? (
            <>
              <DialogHeader>
                <DialogTitle>{draft.line ? `Pay ${people.get(draft.line.affiliateId)?.name}` : "Mark as sent"}</DialogTitle>
                <DialogDescription>{draft.line ? `Collects ${money(draft.line.payable, draft.line.currency)} of approved commission into a draft. No money moves from here.` : `Only do this once you've sent the ${money(draft.payout.amount, draft.payout.currency)}. Its commissions are then marked as paid.`}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="rounded-lg border border-border bg-surface-card p-3 text-sm">
                  <p className="text-xs text-text-secondary">How they want to be paid</p>
                  <p className="whitespace-pre-line text-foreground">{payTo || "They haven't said yet. They can fill it in on their own page."}</p>
                </div>
                <Field label="How you paid" hint="Optional" htmlFor="pay-how"><Input id="pay-how" maxLength={60} value={draft.method} onChange={(e) => setDraft((d) => ({ ...d, method: e.target.value }))} placeholder="e.g. Bank transfer" /></Field>
                <Field label="Reference" hint="The affiliate sees this" htmlFor="pay-ref"><Input id="pay-ref" maxLength={200} value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} placeholder="e.g. Transfer 20418" /></Field>
                {draft.payout ? <label htmlFor="pay-mail" className="flex min-h-11 items-center gap-3 text-sm text-foreground"><Checkbox id="pay-mail" checked={draft.email} disabled={!draft.payout.affiliate?.email} onCheckedChange={(v) => setDraft((d) => ({ ...d, email: v === true }))} /> Email the affiliate that it&apos;s on its way</label> : null}
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
                <Button disabled={busy} onClick={save}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{draft.line ? "Make The Draft" : "Mark As Sent"}</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
      {dialog}
    </MainScreenWrapper>
  );
}

export default AffiliatePayoutsScreen;
