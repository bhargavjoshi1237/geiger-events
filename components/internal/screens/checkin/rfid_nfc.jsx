"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Radio,
  Download,
  Upload,
  Smartphone,
  Info,
  Plus,
  Pencil,
  Trash2,
  Copy,
  RefreshCw,
  KeyRound,
  Zap,
  Link2,
  Unlink,
  Receipt,
  Loader2,
} from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
  Field,
  DataTable,
  EmptyState,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Badge } from "@geiger/ui/badge";
import { Switch } from "@geiger/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import { useProject } from "@/context/project-context";
import { bindingFor, checkBadgeFile } from "@/lib/checkin/badge_file";
import { billTotal, summarizeBills } from "@/lib/checkin/tap_bills";
import { listPassAttendees } from "@/lib/passes/attendees";
import { normalizeBadgeUid } from "@/lib/smart_badges/uid";
import { listEvents, updateEventMeta } from "@/lib/supabase/events";
import { getUser } from "@/lib/supabase/user";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import {
  listEntryPointsByEvent,
  createEntryPoint,
  updateEntryPoint,
  softDeleteEntryPoint,
  listCredentialsByEvent,
  bindCredential,
  setCredentialActive,
  unbindCredential,
  listTapsByEvent,
  settleTap,
  voidTap,
  reopenTap,
  simulateTap,
  normalizeNfcUid,
} from "@/lib/supabase/nfc";
import { putBack, settle } from "@/lib/settle";
import { CheckinSettingsScreen, RowSelect } from "./checkin_kit";
import { AttendeePicker } from "./smart_badges/attendee_picker";
import { WristbandFileDialog } from "./wristband_file_dialog";
import {
  RFID_RANGE_OPTIONS,
  RFID_RANGE_SPECS,
  NFC_BILLING_MODES,
  NFC_BILLING_MODE_HINTS,
  NFC_CURRENCY_OPTIONS,
  NFC_TAP_STATUS_MAP,
  formatMoney,
  formatTime,
  genDeviceKey,
} from "./constants";

// What to ask a badge and a reader vendor for.
function RangeSpecDoc({ range }) {
  const spec = RFID_RANGE_SPECS[range] || RFID_RANGE_SPECS.short;
  return (
    <SectionCard title="What to order" description={spec.summary}>
      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
        <p>
          <span className="font-medium text-foreground">Minimum spec: </span>
          {spec.spec} Give this to your badge/tag vendor and reader vendor — as long as both sides
          match, any manufacturer&apos;s stock will work with any compatible reader.
        </p>
      </div>
    </SectionCard>
  );
}

// Numbered IDs for ordering stock, and the same IDs next to the guest list in order. The first file holds no guest data.
function RangeIdGenerator({ guests, loading }) {
  const [prefix, setPrefix] = useState("");
  const [start, setStart] = useState(1);
  const [padding, setPadding] = useState(4);
  // Null means untouched: as many as there are guests.
  const [count, setCount] = useState(null);

  const effectiveCount = count ?? (guests.length || 100);

  const idAt = (i) => `${prefix}${String(Number(start) + i).padStart(Number(padding) || 0, "0")}`;

  const downloadOrderSheet = () => {
    const n = Number(effectiveCount) || 0;
    if (!n) {
      toast.error("Set how many badges to generate.");
      return;
    }
    downloadCsv(
      [{ header: "badge_id", value: (r) => r.id }],
      Array.from({ length: n }, (_, i) => ({ id: idAt(i) })),
      "badge-id-order-sheet.csv",
    );
    toast.success(`Order sheet exported (${n} IDs).`);
  };

  const downloadCrossCheck = () => {
    const n = Number(effectiveCount) || 0;
    if (!n) {
      toast.error("Set how many badges to generate.");
      return;
    }
    if (guests.length > n) {
      toast.error(`Only ${n} badge IDs for ${guests.length} guests. Raise the count first.`);
      return;
    }
    downloadCsv(
      [
        { header: "badge_id", value: (r) => r.badgeId },
        { header: "name", value: (r) => r.name || "" },
        { header: "email", value: (r) => r.email || "" },
        { header: "ticket_code", value: (r) => r.code || "" },
      ],
      Array.from({ length: n }, (_, i) => ({ badgeId: idAt(i), name: guests[i]?.name, email: guests[i]?.email, code: guests[i]?.code })),
      "badge-ids-with-guests.csv",
    );
    toast.success(`Exported ${n} IDs, ${guests.length} with a guest.`);
  };

  return (
    <SectionCard
      title="Numbered badge IDs"
      description="Make a range of IDs to order stock with, before you know who gets which badge."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Prefix" hint="Optional.">
          <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="EVT-" />
        </Field>
        <Field label="Start at">
          <Input type="number" value={start} onChange={(e) => setStart(e.target.value)} min={0} />
        </Field>
        <Field label="Digits" hint="Zero-padding.">
          <Input type="number" value={padding} onChange={(e) => setPadding(e.target.value)} min={0} max={10} />
        </Field>
        <Field label="Count" hint={`${guests.length} guests`}>
          <Input type="number" value={effectiveCount} onChange={(e) => setCount(e.target.value)} min={0} />
        </Field>
      </div>
      <p className="mt-3 font-mono text-xs text-text-tertiary">
        e.g. {idAt(0)}, {idAt(1)}, {idAt(2)} …
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          onClick={downloadOrderSheet}
        >
          <Download className="h-4 w-4" /> Download order sheet
        </Button>
        <Button
          variant="outline"
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          disabled={loading}
          onClick={downloadCrossCheck}
        >
          <Download className="h-4 w-4" /> Download with guests
        </Button>
      </div>
      <p className="mt-3 text-xs text-text-tertiary">
        The order sheet has no guest data, so it is safe to send to a manufacturer. The other file gives each guest the next ID in the list. Nothing is linked until you check that file under
        Wristbands above, and only if your badges really carry these IDs.
      </p>
    </SectionCard>
  );
}

// A reader posts each tap to /api/nfc/tap; events.nfc_tap finds the guest, lets them in and notes the point's price as owed.
const TAP_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All taps" },
  { value: "pending", label: "Owed" },
  { value: "settled", label: "Paid" },
  { value: "void", label: "Void" },
  { value: "free", label: "Free" },
];

function PointFormInner({ initial, defaultCurrency, onSave, onClose }) {
  const [name, setName] = useState(initial?.name || "");
  const [location, setLocation] = useState(initial?.location || "");
  const [gate, setGate] = useState(initial?.gate || "");
  const [zone, setZone] = useState(initial?.zone || "");
  const [mode, setMode] = useState(initial?.billingMode || "paid_every_tap");
  const [amount, setAmount] = useState(
    initial ? ((Number(initial.amountCents) || 0) / 100).toFixed(2) : "5.00",
  );
  const [currency, setCurrency] = useState(
    initial?.currency || defaultCurrency || "usd",
  );
  const [active, setActive] = useState(initial ? initial.active !== false : true);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      flagField("Name", "Give the entry point a name.");
      return;
    }
    const cents = Math.max(0, Math.round((Number(amount) || 0) * 100));
    if (mode !== "free" && cents <= 0) {
      toast.error("Set an amount above zero — or switch to free entry.");
      return;
    }
    setSaving(true);
    await onSave({
      name: name.trim(),
      location: location.trim(),
      gate: gate.trim(),
      zone: zone.trim(),
      billingMode: mode,
      amountCents: mode === "free" ? 0 : cents,
      currency,
      active,
    });
    setSaving(false);
  };

  return (
    <>
      <div className="grid gap-4">
        <Field label="Name" htmlFor="nfc-point-name">
          <Input
            id="nfc-point-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Dodgems gate"
            autoFocus
          />
        </Field>
        <Field label="Location" htmlFor="nfc-point-loc">
          <Input
            id="nfc-point-loc"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. North field, booth 3"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Gate (optional)">
            <Input value={gate} onChange={(e) => setGate(e.target.value)} placeholder="North entrance" />
          </Field>
          <Field label="Zone (optional)">
            <Input value={zone} onChange={(e) => setZone(e.target.value)} placeholder="VIP" />
          </Field>
        </div>
        <Field label="Billing">
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="h-9 w-full bg-surface-card"><SelectValue /></SelectTrigger>
            <SelectContent>
              {NFC_BILLING_MODES.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-xs text-text-tertiary">{NFC_BILLING_MODE_HINTS[mode]}</p>
        </Field>
        {mode !== "free" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Currency">
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-9 w-full bg-surface-card"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {NFC_CURRENCY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        ) : null}
        <div className="flex items-center justify-between rounded-lg border border-border bg-surface-card px-3 py-2.5">
          <span className="text-sm text-foreground">Active</span>
          <Switch aria-label="Active" checked={active} onCheckedChange={setActive} />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={saving}
          onClick={save}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {saving ? "Saving…" : initial ? "Save" : "Create point"}
        </Button>
      </DialogFooter>
    </>
  );
}

// Shell owns the Dialog open state; the inner form mounts fresh on every open
// (keyed by the edited point) so field state initializes from props with no
// reset effect.
function PointFormDialog({ open, onClose, initial, defaultCurrency, onSave }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit entry point" : "New entry point"}</DialogTitle>
          <DialogDescription>
            One spot with a reader, such as a ride, a VIP area or a bar.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <PointFormInner
            key={initial?.id || "new"}
            initial={initial}
            defaultCurrency={defaultCurrency}
            onSave={onSave}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const TAP_REFUSED = {
  UNKNOWN_UID: "No guest is linked to this wristband yet. Link it below first.",
  POINT_INACTIVE: "Taps are off at this event, or this point is inactive.",
  CREDENTIAL_INACTIVE: "This wristband is disabled.",
  TICKET_INVALID: "This guest's ticket isn't valid here.",
};

// A test tap is a real one: it lets the guest in and adds to what they owe.
function EntryPointRow({ point, onEdit, onDelete, onChanged }) {
  const [reveal, setReveal] = useState(false);
  const [uid, setUid] = useState("");
  const [testing, setTesting] = useState(false);
  const [last, setLast] = useState(null);

  const modeLabel =
    NFC_BILLING_MODES.find((m) => m.value === point.billingMode)?.label ||
    point.billingMode;

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(point.deviceKey);
      toast.success("Device key copied — paste it onto the reader.");
    } catch {
      toast.error("Couldn't copy — select and copy manually.");
    }
  };

  const rotateKey = async () => {
    const next = genDeviceKey();
    const saved = await updateEntryPoint(point.id, { deviceKey: next });
    if (!saved) {
      toast.error("Couldn't rotate the key.");
      return;
    }
    toast.success("Key rotated — update the reader, the old key is dead.");
    setReveal(true);
    onChanged();
  };

  const testTap = async () => {
    const clean = normalizeNfcUid(uid);
    if (!clean) {
      toast.error("Enter a UID to simulate a tap.");
      return;
    }
    setTesting(true);
    const res = await simulateTap({ deviceKey: point.deviceKey, nfcUid: clean });
    setTesting(false);
    setLast(res);
    if (res?.ok) {
      toast.success(
        res.status === "pending"
          ? `${res.attendee?.name || "The guest"} now owes ${formatMoney(res.amount_cents, res.currency)} more`
          : `Tap logged (${res.status})`,
      );
      onChanged();
    } else toast.error(TAP_REFUSED[res?.reason] || "The tap failed. Check the reader key.");
  };

  return (
    <div className="rounded-xl border border-border bg-surface-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-foreground">{point.name}</p>
            {!point.active ? <Badge variant="neutral">Inactive</Badge> : null}
            {/* Set in Check-in → Smart Badges → Entry points; gate is the original admit + bill behaviour. */}
            {point.purpose && point.purpose !== "gate" ? (
              <Badge variant="info">
                {point.purpose === "lead"
                  ? `Leads · ${point.exhibitorName || "no exhibitor"}`
                  : point.purpose === "session"
                    ? `Session · ${point.sessionName || "none"}`
                    : point.purpose === "payment"
                      ? "Payment only"
                      : "Info only"}
              </Badge>
            ) : null}
            <Badge variant="neutral">{modeLabel}</Badge>
            {point.billingMode !== "free" ? (
              <Badge variant="neutral" className="tabular-nums">
                {formatMoney(point.amountCents, point.currency)}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 truncate text-xs text-text-secondary">
            {[point.location, point.gate && `Gate: ${point.gate}`, point.zone && `Zone: ${point.zone}`]
              .filter(Boolean)
              .join(" · ") || "No location set"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => onEdit(point)}>
            <Pencil className="h-4 w-4" /> Edit
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Delete ${point.name || "entry point"}`} onClick={() => onDelete(point)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-subtle px-3 py-2">
        <KeyRound className="h-4 w-4 shrink-0 text-text-tertiary" />
        <span className="font-mono text-sm tracking-wider text-foreground">
          {reveal ? point.deviceKey || "—" : "••••••••••••••••"}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => setReveal((v) => !v)}>
            {reveal ? "Hide" : "Reveal"}
          </Button>
          <Button variant="ghost" size="sm" onClick={copyKey} disabled={!point.deviceKey}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          <Button variant="ghost" size="sm" onClick={rotateKey}>
            <RefreshCw className="h-3.5 w-3.5" /> Rotate
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input
          value={uid}
          onChange={(e) => setUid(e.target.value.toUpperCase())}
          placeholder="Test UID, e.g. A1B2C3"
          className="h-9 max-w-52 font-mono uppercase"
        />
        <Button
          variant="outline"
          size="sm"
          disabled={testing}
          onClick={testTap}
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          Test tap
        </Button>
        {last ? (
          <span className={`text-xs ${last.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}`}>
            {last.ok
              ? `${last.attendee?.name || "?"} · ${last.status}${last.status === "pending" ? ` · ${formatMoney(last.amount_cents, last.currency)}` : ""}${last.deduped ? " · replay" : ""}`
              : `Refused: ${last.reason || "error"}`}
          </span>
        ) : (
          <span className="text-xs text-text-tertiary">Counts as a real tap: the guest is let in or charged.</span>
        )}
      </div>
    </div>
  );
}

// Paid tap points + UID bindings + the pending-bill ledger for one event.
function PaidEntryManager({ defaultCurrency }) {
  const { projectId } = useProject();
  const [events, setEvents] = useState(null); // null = loading
  const [eventId, setEventId] = useState("");
  const [points, setPoints] = useState([]);
  const [creds, setCreds] = useState([]);
  const [taps, setTaps] = useState([]);
  const [guests, setGuests] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [userId, setUserId] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [bindTo, setBindTo] = useState(null);
  const [bindUid, setBindUid] = useState("");
  const [bindRound, setBindRound] = useState(0);
  const [binding, setBinding] = useState(false);
  const [fileCheck, setFileCheck] = useState(null);
  const [credSearch, setCredSearch] = useState("");
  const [tapSearch, setTapSearch] = useState("");
  const [tapStatus, setTapStatus] = useState("all");
  const importRef = useRef(null);
  // Mirrors of the selection for use inside async continuations (effects only
  // setState from promise callbacks, never synchronously).
  const eventIdRef = useRef("");
  const loadedRef = useRef("");
  const requestRef = useRef(0);

  const loadEventData = useCallback(async (id) => {
    const n = requestRef.current + 1;
    requestRef.current = n;
    loadedRef.current = id;
    if (!id) {
      setPoints([]);
      setCreds([]);
      setTaps([]);
      setGuests([]);
      return;
    }
    setRefreshing(true);
    const [p, c, t, people] = await Promise.all([
      listEntryPointsByEvent(id),
      listCredentialsByEvent(id),
      listTapsByEvent(id),
      listPassAttendees(id, projectId),
    ]);
    if (loadedRef.current !== id || requestRef.current !== n) return;
    if (!p || !c || !t || !people) toast.error("Some of this event's wristband data didn't load. Reload the page.");
    setPoints(p ?? []);
    setCreds(c ?? []);
    setTaps(t ?? []);
    setGuests((people ?? []).filter((g) => g.source === "registration" || g.source === "order"));
    setRefreshing(false);
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      const list = rows ?? [];
      setEvents(list);
      const next = list.some((e) => e.id === eventIdRef.current)
        ? eventIdRef.current
        : list[0]?.id || "";
      eventIdRef.current = next;
      setEventId(next);
      if (loadedRef.current !== next) loadEventData(next);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, loadEventData]);

  const loading = events === null;
  const eventList = events ?? [];

  // A new round empties the guest search too.
  const clearBinding = () => {
    setBindTo(null);
    setBindUid("");
    setBindRound((n) => n + 1);
  };

  const pickEvent = (id) => {
    eventIdRef.current = id;
    setEventId(id);
    clearBinding();
    loadEventData(id);
  };

  const refresh = () => loadEventData(eventIdRef.current);

  const event = eventList.find((e) => e.id === eventId) || null;

  const savePoint = async (patch) => {
    if (editing) {
      const saved = await updateEntryPoint(editing.id, patch);
      if (!saved) {
        toast.error("Couldn't save your changes.");
        return;
      }
      toast.success("Entry point saved.");
    } else {
      const saved = await createEntryPoint({
        id: crypto.randomUUID(),
        projectId,
        eventId,
        deviceKey: genDeviceKey(),
        createdBy: userId,
        ...patch,
      });
      if (!saved) {
        toast.error("Couldn't create the entry point.");
        return;
      }
      toast.success("Entry point created — copy its device key onto the reader.");
    }
    setDialogOpen(false);
    setEditing(null);
    refresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const index = points.findIndex((p) => p.id === deleteTarget.id);
    setDeleteTarget(null);
    setPoints((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    await settle(softDeleteEntryPoint(deleteTarget.id), {
      success: `Deleted "${deleteTarget.name}".`,
      error: `Couldn't delete "${deleteTarget.name}". Try again.`,
      undo: () => setPoints((prev) => putBack(prev, deleteTarget, index)),
    });
  };

  const toggleEvent = async (value) => {
    const before = event.checkinDoorKiosk;
    const next = { ...(before || {}), rfid: value };
    const put = (bag) => setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, checkinDoorKiosk: bag } : e)));
    put(next);
    if ((await updateEventMeta(event.id, { checkinDoorKiosk: next })) === false) {
      put(before);
      toast.error("Couldn't save. Try again.");
    }
  };

  const bind = (person, uid) => bindCredential({ eventId, projectId, nfcUid: uid, ...bindingFor(person) });

  const bindNow = async () => {
    const key = normalizeBadgeUid(bindUid);
    if (!key) return toast.error("Enter the chip ID printed on the wristband or shown by your reader.");
    // One that is already on the list keeps its spelling, so it moves instead of being added twice.
    const known = creds.find((c) => normalizeBadgeUid(c.nfcUid) === key);
    setBinding(true);
    const saved = await bind(bindTo, known?.nfcUid || key);
    setBinding(false);
    if (!saved) return toast.error("Couldn't link that wristband. Try again.");
    toast.success(`Linked ${key} to ${bindTo.name}.`);
    clearBinding();
    refresh();
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text().catch(() => null);
    if (text === null) return toast.error("Couldn't read that file.");
    const result = checkBadgeFile(text, guests, creds);
    if (result.error) return toast.error(result.error);
    setFileCheck({ name: file.name, ...result });
  };

  const downloadGuests = () => {
    // Wristbands linked before guests had a key of their own belong to the registration itself.
    const uidOf = new Map(creds.filter((c) => c.active).map((c) => [c.attendeeKey || `reg:${c.registrationId}`, c.nfcUid]));
    downloadCsv(
      [
        { header: "nfc_uid", value: (g) => uidOf.get(g.key) || "" },
        { header: "ticket_code", value: (g) => g.code },
        { header: "name", value: (g) => g.name },
        { header: "email", value: (g) => g.email },
      ],
      guests,
      "wristbands.csv",
    );
  };

  const tapAction = async (tap, fn, status, done) => {
    setTaps((prev) => prev.map((t) => (t.id === tap.id ? { ...t, status } : t)));
    const saved = await fn(tap.id);
    if (saved) toast.success(done);
    else toast.error("Couldn't update that tap. Try again.");
    refresh();
  };

  const guestById = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests]);

  const filteredCreds = useMemo(() => {
    const q = credSearch.trim().toLowerCase();
    return creds.filter((c) => {
      if (!q) return true;
      const guest = guestById.get(c.registrationId || c.orderId);
      return [c.nfcUid, c.label, guest?.name, guest?.email].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [creds, credSearch, guestById]);

  const pointName = useMemo(
    () => new Map(points.map((p) => [p.id, p.name])),
    [points],
  );

  const filteredTaps = useMemo(() => {
    const q = tapSearch.trim().toLowerCase();
    return taps.filter(
      (t) =>
        (tapStatus === "all" ? true : t.status === tapStatus) &&
        (q
          ? String(t.attendeeName || "").toLowerCase().includes(q) ||
            t.nfcUid.toLowerCase().includes(q)
          : true),
    );
  }, [taps, tapSearch, tapStatus]);

  const bills = useMemo(() => summarizeBills(taps), [taps]);
  const openBills = useMemo(() => bills.filter((b) => b.pendingCents > 0), [bills]);
  const credPager = usePagination(filteredCreds, { resetKey: `${eventId}|${credSearch}` });
  const tapPager = usePagination(filteredTaps, { resetKey: `${eventId}|${tapSearch}|${tapStatus}` });

  const credColumns = [
    {
      key: "uid",
      header: "Chip ID",
      className: "whitespace-nowrap font-mono",
      headClassName: "whitespace-nowrap",
      render: (c) => c.nfcUid,
    },
    {
      key: "who",
      header: "Attendee",
      className: "w-full",
      headClassName: "w-full",
      render: (c) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">
            {c.label || guestById.get(c.registrationId || c.orderId)?.name || "—"}
          </p>
          <p className="truncate text-xs text-text-secondary">
            {guestById.get(c.registrationId || c.orderId)?.email || ""}
          </p>
        </div>
      ),
    },
    {
      key: "state",
      header: "State",
      className: "whitespace-nowrap",
      headClassName: "whitespace-nowrap",
      render: (c) => (
        <Badge variant="neutral">{c.active ? "Active" : "Disabled"}</Badge>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "whitespace-nowrap text-right",
      headClassName: "whitespace-nowrap",
      render: (c) => (
        <div className="flex justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const saved = await setCredentialActive(c.id, !c.active);
              if (!saved) toast.error("Couldn't update that wristband. Try again.");
              else refresh();
            }}
          >
            {c.active ? "Disable" : "Enable"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Unlink wristband"
            onClick={async () => {
              setCreds((prev) => prev.filter((x) => x.id !== c.id));
              const ok = await unbindCredential(c.id);
              if (!ok) {
                toast.error("Couldn't unlink that wristband. Try again.");
                refresh();
              } else toast.success("Wristband unlinked.");
            }}
          >
            <Unlink className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  const tapColumns = [
    {
      key: "when",
      header: "Time",
      className: "whitespace-nowrap text-xs text-text-secondary",
      headClassName: "whitespace-nowrap",
      render: (t) => formatTime(t.tappedAt) || "—",
    },
    {
      key: "who",
      header: "Attendee",
      className: "w-full",
      headClassName: "w-full",
      render: (t) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{t.attendeeName || "—"}</p>
          <p className="truncate font-mono text-[11px] text-text-tertiary">{t.nfcUid}</p>
        </div>
      ),
    },
    {
      key: "point",
      header: "Point",
      className: "whitespace-nowrap",
      headClassName: "whitespace-nowrap",
      render: (t) => pointName.get(t.entryPointId) || "Deleted point",
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      className: "whitespace-nowrap text-right tabular-nums",
      headClassName: "whitespace-nowrap",
      render: (t) => formatMoney(t.amountCents, t.currency),
    },
    {
      key: "status",
      header: "Status",
      className: "whitespace-nowrap",
      headClassName: "whitespace-nowrap",
      render: (t) => <StatusPill status={t.status} map={NFC_TAP_STATUS_MAP} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "whitespace-nowrap text-right",
      headClassName: "whitespace-nowrap",
      render: (t) =>
        t.status === "pending" ? (
          <div className="flex justify-end gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => tapAction(t, (id) => settleTap(id, userId || ""), "settled", "Marked as paid.")}>
              Mark as paid
            </Button>
            <Button variant="ghost" size="sm" onClick={() => tapAction(t, voidTap, "void", "Tap voided.")}>
              Void
            </Button>
          </div>
        ) : t.status === "void" || t.status === "settled" ? (
          <Button variant="ghost" size="sm" onClick={() => tapAction(t, reopenTap, "pending", "Tap reopened.")}>
            Reopen
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <SectionCard
        title="Entry points"
        description="Each point is a reader, free or with its own price. A paid tap adds to what the guest owes; you take the money at your till."
        action={
          <Button
            size="sm"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={!eventId}
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> New point
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="max-w-xs">
            <Select value={eventId} onValueChange={pickEvent}>
              <SelectTrigger aria-label="Event" className="h-9 w-full bg-surface-card">
                <SelectValue placeholder={loading ? "Loading events…" : "Pick an event"} />
              </SelectTrigger>
              <SelectContent>
                {eventList.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!eventList.length && !loading ? (
            <p className="text-sm text-text-secondary">
              Create an event first — entry points live on events.
            </p>
          ) : null}
          {event ? (
            <SettingsList>
              <SettingRow
                title="Taps at this event"
                description="When this is off, gate and payment readers refuse every tap. Session, lead and info readers belong to Smart Badges and keep working."
                checked={event.checkinDoorKiosk?.rfid === true}
                onCheckedChange={toggleEvent}
              />
            </SettingsList>
          ) : null}
          {refreshing ? (
            <div className="flex items-center gap-2 text-sm text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading points…
            </div>
          ) : points.length ? (
            <div className="grid gap-3">
              {points.map((p) => (
                <EntryPointRow
                  key={p.id}
                  point={p}
                  onEdit={(pt) => {
                    setEditing(pt);
                    setDialogOpen(true);
                  }}
                  onDelete={setDeleteTarget}
                  onChanged={refresh}
                />
              ))}
            </div>
          ) : eventId ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle px-6 py-10">
              <p className="text-center text-sm text-text-secondary">
                No entry points yet — add the ride gate, VIP zone, or bar
                counter and set its price.
              </p>
            </div>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard
        title="Wristbands"
        description="Link each chip ID to a guest. A reader refuses a wristband until it is linked here."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!guests.length} onClick={downloadGuests} className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
              <Download className="h-4 w-4" /> Guest file
            </Button>
            <Button variant="outline" size="sm" disabled={!eventId || refreshing} onClick={() => importRef.current?.click()} className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
              <Upload className="h-4 w-4" /> Check a file
            </Button>
          </div>
        }
      >
        <input ref={importRef} type="file" accept=".csv,text/csv" className="hidden" onChange={pickFile} />
        <div className="space-y-4">
          <AttendeePicker key={`${eventId}-${bindRound}`} roster={guests} selectedKey={bindTo?.key} onSelect={setBindTo} limit={5} />
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <Input
              value={bindUid}
              onChange={(e) => setBindUid(e.target.value.toUpperCase())}
              placeholder={bindTo ? `Chip ID for ${bindTo.name}` : "Pick a guest, then enter the chip ID"}
              aria-label="Chip ID"
              className="h-10 bg-surface-card font-mono"
              disabled={!bindTo}
            />
            <Button className="h-10 bg-primary text-primary-foreground hover:bg-primary/90" disabled={!bindTo || !bindUid.trim() || binding} onClick={bindNow}>
              {binding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Link
            </Button>
          </div>
          <p className="text-xs text-text-tertiary">
            Linking many: download the guest file, fill in the <span className="font-mono">nfc_uid</span> column (or have your printer do it), then check the file here. You see every line that doesn&apos;t fit
            before anything is saved.
          </p>
          <Toolbar>
            <SearchInput value={credSearch} onChange={setCredSearch} placeholder="Search wristbands…" />
          </Toolbar>
          {filteredCreds.length ? (
            <>
              <DataTable columns={credColumns} data={credPager.pageItems} getRowKey={(c) => c.id} />
              <ListPagination {...credPager} itemLabel="wristbands" />
            </>
          ) : (
            <EmptyState
              icon={Smartphone}
              title={creds.length ? "No matches" : "No wristbands linked"}
              description={creds.length ? "Try a different search." : "Link the first one above, or check a file."}
            />
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="Unpaid taps"
        description="Taps at paid points are a list of what guests owe. Nothing is charged here: take the money at your till, then mark the tap as paid."
      >
        <div className="space-y-4">
          <StatsBar
            stats={[
              { label: "Owed now", value: billTotal(bills, "pendingCents", formatMoney, defaultCurrency), footer: `${openBills.length} open bill${openBills.length === 1 ? "" : "s"}` },
              { label: "Marked as paid", value: billTotal(bills, "settledCents", formatMoney, defaultCurrency), footer: "Taken at your till, not by card here" },
              { label: "Taps", value: taps.length.toLocaleString("en-US"), footer: "At every reader" },
            ]}
            columns={3}
          />
          {openBills.length ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Open bills</p>
              <DataTable
                columns={[
                  {
                    key: "who",
                    header: "Attendee",
                    className: "w-full",
                    headClassName: "w-full",
                    render: (b) => (
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{b.name}</p>
                        <p className="truncate font-mono text-[11px] text-text-tertiary">{b.uid}</p>
                      </div>
                    ),
                  },
                  {
                    key: "taps",
                    header: "Taps",
                    align: "right",
                    className: "whitespace-nowrap text-right tabular-nums",
                    headClassName: "whitespace-nowrap",
                    render: (b) => b.taps,
                  },
                  {
                    key: "pending",
                    header: "Owes",
                    align: "right",
                    className: "whitespace-nowrap text-right font-semibold tabular-nums text-amber-800 dark:text-amber-200",
                    headClassName: "whitespace-nowrap",
                    render: (b) => formatMoney(b.pendingCents, b.currency),
                  },
                ]}
                data={openBills}
                getRowKey={(b) => b.key}
              />
            </div>
          ) : null}
          <Toolbar>
            <FilterDropdown
              value={tapStatus}
              onValueChange={setTapStatus}
              options={TAP_STATUS_FILTER_OPTIONS}
              height="h-9"
            />
            <SearchInput value={tapSearch} onChange={setTapSearch} placeholder="Search taps…" />
          </Toolbar>
          {filteredTaps.length ? (
            <>
              <DataTable columns={tapColumns} data={tapPager.pageItems} getRowKey={(t) => t.id} />
              <ListPagination {...tapPager} itemLabel="taps" />
            </>
          ) : (
            <EmptyState
              icon={Receipt}
              title={taps.length ? "No matches" : "No taps yet"}
              description={
                taps.length
                  ? "Try a different search or status filter."
                  : "Taps from the readers appear here with their charge and status."
              }
            />
          )}
        </div>
      </SectionCard>

      <RangeIdGenerator guests={guests} loading={refreshing} />

      <WristbandFileDialog check={fileCheck} bind={bind} onClose={() => setFileCheck(null)} onDone={refresh} />

      <PointFormDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        initial={editing}
        defaultCurrency={defaultCurrency}
        onSave={savePoint}
      />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete entry point</DialogTitle>
            <DialogDescription>
              Delete <span className="font-medium text-foreground">{deleteTarget?.name}</span>?
              Its reader key stops working immediately. Past taps and bills are kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button className="bg-red-500/90 text-white hover:bg-red-500" onClick={handleDelete}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RfidNfcScreen() {
  return (
    <CheckinSettingsScreen
      title="RFID / NFC"
      description="Let guests in, or charge them, when they tap a wristband, card or badge on a reader."
      icon={Radio}
      feature="rfid"
      enableLabel="RFID / NFC"
      enableHint="Admit attendees by tapping a wristband, card, or NFC badge."
    >
      {({ slice, set, enabled }) =>
        !enabled ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-subtle px-6 py-12">
            <p className="text-center text-sm text-text-secondary">
              Turn on RFID / NFC and save to set up readers and wristbands.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <SectionCard title="Defaults" description="You need your own readers and wristbands, cards or badges. A guest's phone can't be tapped as one.">
              <SettingsList>
                <SettingRow
                  title="Read range"
                  description="Decides what the order guide at the bottom of this page asks for."
                  control={
                    <RowSelect
                      value={slice.range}
                      onChange={(v) => set({ range: v })}
                      options={RFID_RANGE_OPTIONS}
                    />
                  }
                />
                <SettingRow
                  title="Currency for new entry points"
                  description="Each point keeps its own price and currency."
                  control={
                    <RowSelect
                      value={slice.billingCurrency || "usd"}
                      onChange={(v) => set({ billingCurrency: v })}
                      options={NFC_CURRENCY_OPTIONS}
                    />
                  }
                />
              </SettingsList>
            </SectionCard>
            <PaidEntryManager defaultCurrency={slice.billingCurrency || "usd"} />
            <RangeSpecDoc range={slice.range} />
          </div>
        )
      }
    </CheckinSettingsScreen>
  );
}

export default RfidNfcScreen;
