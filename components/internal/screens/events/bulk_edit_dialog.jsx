"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Info, Loader2, SlidersHorizontal, Tag } from "lucide-react";
import { toast } from "sonner";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { SegmentedTabs } from "@geiger/ui/segmented-tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Switch } from "@geiger/ui/switch";

import { Field, LoadError } from "@/components/internal/shared/screen_kit";
import { useRbac } from "@/context/rbac-context";
import { ALL_TICKETS, changeProblem, planBulkEdit, ticketNames, undoEdit } from "@/lib/events/bulk_edit";
import { bulkEditEvents, listEventsByIds } from "@/lib/supabase/events";
import { EventTimeField } from "./date_time_fields";
import { EVENT_STATUS_MAP, formatDate } from "./sample_data";

const KINDS = [
  { value: "prices", label: "Prices", icon: Tag },
  { value: "dates", label: "Dates", icon: CalendarDays },
  { value: "field", label: "Status", icon: SlidersHorizontal },
];
const FIELDS = {
  status: { label: "Status", options: Object.keys(EVENT_STATUS_MAP).map((value) => ({ value, label: value })) },
  visibility: { label: "Visibility", options: ["Public", "Unlisted", "Private"].map((value) => ({ value, label: value })) },
  isListable: { label: "Event wall", options: [{ value: true, label: "Shown" }, { value: false, label: "Hidden" }] },
};
const EVERY = "all-paid-tickets";
const WHY = {
  changed: "was edited by someone else in the meantime",
  denied: "can't be changed by your role",
  gone: "has been deleted",
  failed: "couldn't be saved",
};
const events = (n) => `${n} ${n === 1 ? "event" : "events"}`;

function Pick({ value, onChange, options, label }) {
  return (
    <Select value={String(value)} onValueChange={(next) => onChange(options.find((o) => String(o.value) === next).value)}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={String(o.value)} value={String(o.value)}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function PriceFields({ form, set, names }) {
  const tickets = [{ value: EVERY, label: "All paid tickets" }, ...names.map((name) => ({ value: name, label: name }))];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tickets"><Pick label="Tickets" value={form.ticket} onChange={set("ticket")} options={tickets} /></Field>
        <Field label="Change">
          <Pick label="Change" value={form.how} onChange={set("how")}
            options={[{ value: "up", label: "Raise by" }, { value: "down", label: "Lower by" }, { value: "set", label: "Set to" }]} />
        </Field>
        <Field label="Amount" htmlFor="bulk-amount">
          <Input id="bulk-amount" type="number" min="0" step="any" inputMode="decimal" value={form.amount} onChange={(e) => set("amount")(e.target.value)} placeholder="0" />
        </Field>
        {form.how === "set" ? null : (
          <Field label="Measured in">
            <Pick label="Measured in" value={form.unit} onChange={set("unit")} options={[{ value: "percent", label: "Percent" }, { value: "amount", label: "Each event's currency" }]} />
          </Field>
        )}
      </div>
      <label className="flex items-center gap-3 text-sm text-foreground">
        <Switch checked={form.round} onCheckedChange={set("round")} /> Round to whole amounts
      </label>
    </div>
  );
}

function DateFields({ form, set }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Move" htmlFor="bulk-days">
        <Input id="bulk-days" type="number" min="0" step="1" inputMode="numeric" value={form.shift} onChange={(e) => set("shift")(e.target.value)} placeholder="0" />
      </Field>
      <Field label="Direction">
        <Pick label="Direction" value={form.direction} onChange={set("direction")}
          options={[{ value: "1", label: "Days later" }, { value: "7", label: "Weeks later" }, { value: "-1", label: "Days earlier" }, { value: "-7", label: "Weeks earlier" }]} />
      </Field>
      <Field label="New start time (optional)" htmlFor="bulk-time">
        <EventTimeField id="bulk-time" value={form.time} onChange={set("time")} />
      </Field>
    </div>
  );
}

function StatusFields({ form, setForm }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Setting">
        <Pick label="Setting" value={form.field} onChange={(field) => setForm((f) => ({ ...f, field, value: "" }))}
          options={Object.entries(FIELDS).map(([value, f]) => ({ value, label: f.label }))} />
      </Field>
      <Field label="New value">
        <Pick key={form.field} label="New value" value={form.value} onChange={(value) => setForm((f) => ({ ...f, value }))} options={FIELDS[form.field].options} />
      </Field>
    </div>
  );
}

function PreviewRow({ row }) {
  return (
    <li className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <span className={row.skip ? "text-text-secondary" : "font-medium text-foreground"}>{row.event.name}</span>
      {row.skip ? <span className="text-text-secondary sm:text-right">{row.skip}</span> : (
        <span className="space-y-1">
          {row.lines.map((line, i) => (
            <span key={i} className="flex flex-wrap items-center gap-x-1.5 tabular-nums text-foreground sm:justify-end">
              <span className="text-text-secondary">{line.label}</span>
              {line.date ? formatDate(line.from) : line.from}
              <ArrowRight className="h-3.5 w-3.5 text-text-secondary" aria-label="becomes" />
              <span className="font-medium">{line.date ? formatDate(line.to) : line.to}</span>
            </span>
          ))}
        </span>
      )}
    </li>
  );
}

function Notes({ kind, rows }) {
  const emailed = rows.filter((r) => r.notifies).length;
  const past = rows.filter((r) => r.past).length;
  const notes = [
    emailed ? `Ticket holders of ${events(emailed)} will be emailed the new details about ten minutes after you save.` : "",
    past ? `${events(past)} would have a date that has already passed.` : "",
    rows.some((r) => r.movesOthers) ? "Sale windows, deadlines and schedule days move too. On events that are already live, dates that have passed stay as they are." : "",
    kind === "prices" && rows.length ? "Bundle prices and demand price limits don't change. Orders already placed keep their price." : "",
  ].filter(Boolean);
  if (!notes.length) return null;
  return (
    <ul className="space-y-1.5 text-sm text-text-secondary">
      {notes.map((note) => <li key={note} className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" />{note}</li>)}
    </ul>
  );
}

// One change across the chosen events, shown event by event before anything is saved. `onSaved` gets the events as they are now; `onClose` gets true once something was saved.
export function BulkEditDialog({ ids, onClose, onSaved }) {
  const { can } = useRbac();
  const [fresh, setFresh] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [kind, setKind] = useState("prices");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    ticket: EVERY, how: "up", unit: "percent", amount: "", round: false, shift: "", direction: "1", time: "", field: "status", value: "",
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  // Worked out from what is saved now, not from a list that may have been open for hours.
  useEffect(() => {
    let alive = true;
    listEventsByIds(ids).then((rows) => {
      if (!alive) return;
      setFailed(!rows);
      if (rows) setFresh(ids.map((id) => rows.find((e) => e.id === id)).filter(Boolean));
    });
    return () => {
      alive = false;
    };
  }, [ids, attempt]);

  const names = useMemo(() => ticketNames(fresh || []), [fresh]);
  const change = useMemo(() => {
    if (kind === "prices") return { kind, ticket: form.ticket === EVERY ? ALL_TICKETS : form.ticket, how: form.how, unit: form.unit, amount: form.amount, round: form.round };
    if (kind === "dates") return { kind, days: Number(form.shift || 0) * Number(form.direction), time: form.time };
    return { kind, field: form.field, value: form.value };
  }, [kind, form]);
  const problem = changeProblem(change);
  const rows = useMemo(() => {
    const access = (id) => ({ canEdit: can("events.event.edit", { scopeId: id }), canPublish: can("events.event.publish", { scopeId: id }) });
    return planBulkEdit(fresh || [], change, { access });
  }, [fresh, change, can]);
  const ready = rows.filter((r) => r.edit);

  const undo = async (edits) => {
    const back = ((await bulkEditEvents(edits.map(undoEdit))) || []).filter((r) => r.status === "ok");
    onSaved(back.map((r) => r.event));
    if (back.length === edits.length) toast.success(`Put back ${events(back.length)}.`);
    else toast.error(`Put back ${back.length} of ${events(edits.length)}. The others have changed since.`);
  };

  const save = async () => {
    setSaving(true);
    const edits = ready.map((r) => r.edit);
    const results = await bulkEditEvents(edits);
    setSaving(false);
    if (!results) return toast.error("Couldn't save the changes. Nothing was changed, so try again.");
    const saved = results.filter((r) => r.status === "ok");
    const missed = results.filter((r) => r.status !== "ok");
    if (saved.length) {
      onSaved(saved.map((r) => r.event));
      const done = edits.filter((e) => saved.some((r) => r.id === e.id));
      toast.success(`Changed ${events(saved.length)}.`, { duration: 10000, action: { label: "Undo", onClick: () => undo(done) } });
    }
    if (missed.length) {
      const first = missed[0];
      const name = ready.find((r) => r.event.id === first.id)?.event.name || "An event";
      toast.error(`"${name}" ${WHY[first.status] || WHY.failed}${missed.length > 1 ? `, and ${missed.length - 1} more weren't changed` : ""}.`);
    }
    return onClose(saved.length > 0);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col overflow-hidden bg-background">
        <DialogHeader>
          <DialogTitle>Edit {events(ids.length)}</DialogTitle>
          <DialogDescription>Choose one change and check what it does to each event. Nothing is saved until you confirm.</DialogDescription>
        </DialogHeader>
        {failed ? <LoadError what="these events" onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} /> : !fresh ? (
          <div className="flex justify-center py-16"><LogoLoading size={40} /></div>
        ) : (
          <div className="-mx-1 min-h-0 space-y-5 overflow-y-auto px-1">
            <SegmentedTabs tabs={KINDS} value={kind} onChange={setKind} />
            {kind === "prices" ? <PriceFields form={form} set={set} names={names} /> : kind === "dates" ? <DateFields form={form} set={set} /> : <StatusFields form={form} setForm={setForm} />}
            {problem ? <p className="text-sm text-text-secondary">{problem}</p> : (
              <>
                <Notes kind={kind} rows={ready} />
                <ul aria-label="Preview" className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
                  {rows.map((row) => <PreviewRow key={row.event.id} row={row} />)}
                </ul>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={saving || Boolean(problem) || !ready.length} onClick={save}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {!problem && !ready.length && fresh ? "Nothing to Change" : `Change ${events(problem ? ids.length : ready.length)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
