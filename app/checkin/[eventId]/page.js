"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Armchair, CheckCircle2, DoorOpen, IdCard, LogIn, LogOut, Search, UserCheck, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { IconInput } from "@/components/internal/shared/icon_input";
import { SegmentedTabs } from "@/components/internal/shared/screen_kit";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { checkinStats } from "@/lib/supabase/checkin";
import { places, refusal } from "@/lib/checkin/door_rules";
import { liveCodeStaffText } from "@/lib/checkin/live_code";
import { blockedMessage, rowKey } from "@/lib/checkin/scan";
import { capFor } from "@/lib/checkin/offline/lookup";
import { describeOutcome } from "@/lib/checkin/offline/feedback";
import { useCheckinEngine } from "@/lib/checkin/offline/use_checkin_engine";
import { useCheckinServiceWorker } from "@/lib/checkin/offline/sw_client";
import { AccessGate } from "@/components/checkin_routes/access_gate";
import { StaffEvent } from "@/components/checkin_routes/staff_event";
import { RouteShell } from "@/components/checkin_routes/route_shell";
import { QrScanner } from "@/components/checkin_routes/qr_scanner";
import { OfflineBanner } from "@/components/checkin_routes/offline_banner";
import { CapacityOverrideDialog } from "@/components/checkin_routes/capacity_override_dialog";
import { OccupancyChip, ScanFeedback, buzz } from "@/components/checkin_routes/scan_feedback";

const MODES = [
  { label: "Entry", value: "entry", icon: LogIn },
  { label: "Exit", value: "exit", icon: LogOut },
];

const enabledOnly = (list) => (Array.isArray(list) ? list.filter((x) => x && x.enabled !== false) : []);

// Staff compare the guest's ID with the ticket before it is used; nothing is recorded until they say it matches.
function IdCheck({ row, busy, onMatch, onCancel }) {
  return (
    <div role="alertdialog" aria-label="Check ID" className="space-y-3 rounded-xl border border-border-strong bg-surface-subtle p-4">
      <div className="flex items-start gap-3">
        <IdCard className="mt-0.5 h-6 w-6 shrink-0 text-text-secondary" />
        <div className="min-w-0">
          <p className="text-sm text-text-secondary">Check ID. It has to show this name:</p>
          <p className="break-words text-xl font-semibold text-foreground">{row.name || "No name on this ticket"}</p>
          {row.partySize > 1 ? <p className="text-sm text-text-secondary">One ticket for {row.partySize} people. The person who booked has to be here.</p> : null}
        </div>
      </div>
      <div className="flex gap-2">
        <Button autoFocus className="h-11 flex-1 bg-primary text-primary-foreground hover:bg-primary/90" disabled={busy} onClick={onMatch}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />} ID matches, admit
        </Button>
        <Button variant="outline" className="h-11 border-border bg-transparent" disabled={busy} onClick={onCancel}>
          Don&apos;t admit
        </Button>
      </div>
    </div>
  );
}

function Scanner({ eventId, code, role, exit, event }) {
  const { engine, status } = useCheckinEngine({ eventId, code, role, route: "checkin" });
  const [stats, setStats] = useState(null);
  const [mode, setMode] = useState("entry");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [lastQuery, setLastQuery] = useState("");
  const [searchNote, setSearchNote] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [sessionId, setSessionId] = useState("");
  const [gate, setGate] = useState("");
  const [zone, setZone] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [overrideTarget, setOverrideTarget] = useState(null);
  const [scanOcc, setScanOcc] = useState(null);
  const [paused, setPaused] = useState(false);
  const [idTarget, setIdTarget] = useState(null);
  const fbTimer = useRef(null);

  // The snapshot carries what this code may do and where, with or without a connection.
  const meta = status.eventMeta;
  const rules = meta?.rules;
  const sessions = meta?.sessions || [];
  const { gates, zones, limited } = places(rules, enabledOnly(meta?.gates), enabledOnly(meta?.zones));
  const online = status.online;

  // A code for a single place starts there.
  const [placed, setPlaced] = useState(false);
  if (limited && !placed) {
    setPlaced(true);
    if (gates.length + zones.length === 1) {
      setGate(gates[0]?.name || "");
      setZone(zones[0]?.name || "");
    }
  }
  const stopped = refusal(rules, { method: rules?.scanner?.qr === false ? "manual" : "qr", gate, zone });

  const refreshStats = useCallback(() => {
    if (!online) return;
    checkinStats(eventId, code).then((s) => s && setStats(s));
  }, [eventId, code, online]);

  useEffect(() => {
    refreshStats();
    const t = setInterval(refreshStats, 15000);
    return () => clearInterval(t);
  }, [refreshStats]);

  // Live count for the area this scanner works: the newest of the last scan's answer and the heartbeat.
  const cap = capFor(status.caps, zone, sessionId);
  const capKey = cap ? cap.zoneKey || "" : null;
  const beat = cap ? status.occupancy.find((o) => (o.zoneKey || "") === capKey) : null;
  const occ =
    cap && scanOcc && scanOcc.key === capKey && scanOcc.beatAt === (status.occupancyAt || 0)
      ? scanOcc
      : beat
        ? { occupancy: beat.occupancy, cap: beat.hardCap, warnPct: beat.warnPct }
        : null;

  const show = (outcome, row, method) => {
    const next = describeOutcome({ ...outcome, seatLabel: row?.seatLabel });
    const overridable =
      outcome.kind === "capacity" && outcome.reason === "capacity_full" && outcome.canOverride && online;
    setFeedback({ ...next, override: overridable ? { ...outcome, row, method } : null });
    buzz(next.kind);
    if (fbTimer.current) clearTimeout(fbTimer.current);
    fbTimer.current = setTimeout(() => setFeedback(null), overridable ? 9000 : next.kind === "due" ? 7000 : next.kind === "success" && !next.seat ? 2600 : 4200);
    if (outcome.cap !== null && outcome.cap !== undefined && outcome.occupancy !== null && outcome.occupancy !== undefined) {
      const key = capFor(status.caps, outcome.zone, sessionId)?.zoneKey ?? "";
      // Shown until the next heartbeat brings a newer count.
      setScanOcc({ key, occupancy: outcome.occupancy, cap: outcome.cap, warnPct: outcome.warnPct || cap?.warnPct, beatAt: status.occupancyAt || 0 });
    }
  };

  const waiting = (row) => row.admissible && !row.checkedIn;
  const start = (row, method) => {
    if (mode === "entry" && rules?.checkId && waiting(row)) {
      setFeedback(null);
      setIdTarget({ row, method });
      return null;
    }
    return act(row, method);
  };

  const act = async (row, method, overrideReason = null) => {
    const key = rowKey(row);
    setBusyId(key);
    const opts = { method, gate, zone, sessionId, staff: role?.name || null, overrideReason };
    const outcome = mode === "exit" ? await engine.exit(row, opts) : await engine.admit(row, opts);
    setBusyId(null);
    show(outcome, row, method);
    const inside =
      outcome.kind === "success" || (outcome.kind === "already" && outcome.reason === "inside")
        ? true
        : outcome.kind === "exit" || outcome.kind === "notInside"
          ? false
          : null;
    if (inside !== null) {
      setResults((prev) => prev.map((r) => (rowKey(r) === key ? { ...r, checkedIn: inside } : r)));
    }
    if (outcome.kind === "success" || outcome.kind === "exit") refreshStats();
    return outcome;
  };

  const runSearch = async (text) => {
    const q = text.trim();
    if (!q) {
      setResults([]);
      setLastQuery("");
      setSearchNote("");
      return;
    }
    setSearching(true);
    const res = await engine.search(q, { sessionId, zone });
    setSearching(false);
    setResults(res.rows || []);
    setLastQuery(q);
    setSearchNote(
      res.unavailable
        ? "No connection, and this device has no offline guest list."
        : res.source === "local"
          ? "Searched this device's offline guest list."
          : "",
    );
  };

  const onScan = async (text) => {
    setPaused(true);
    try {
      const res = await engine.resolveScan(text, { sessionId, zone, exit: mode === "exit" });
      setQuery(res.query || "");
      setResults(res.rows || []);
      setLastQuery(res.query || "");
      setSearchNote("");
      if (res.row) await start(res.row, "qr");
      else if (res.codeProblem) show({ kind: "error", message: liveCodeStaffText(res.codeProblem) });
      else if (res.unavailable) show({ kind: "error", message: "No connection, and this device has no offline guest list" });
      else if (res.offline && (!res.rows?.length || res.byId)) {
        show({ kind: "error", message: "Not in this device's offline guest list — it may be newer than the last refresh" });
      } else if (!res.rows?.length || res.byId) show({ kind: "error", message: "No match for that code" });
    } finally {
      setTimeout(() => setPaused(false), 1200);
    }
  };

  const confirmOverride = async (reason) => {
    const target = overrideTarget;
    if (!target) return;
    await act(target.row, target.method, reason);
    setOverrideTarget(null);
  };

  const showNoMatches = !searching && !!lastQuery && results.length === 0;
  const exitMode = mode === "exit";

  return (
    <RouteShell
      title={event?.name || meta?.name || "Check-in"}
      subtitle={role?.name ? `Scanning as ${role.name}` : "Scanner"}
      count={stats}
      onExit={exit}
      banner={<OfflineBanner status={status} onSync={() => engine.syncNow({ manual: true })} />}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs tabs={MODES} value={mode} onChange={(next) => { setMode(next); setIdTarget(null); }} />
          {occ ? <OccupancyChip label={cap?.zone || zone || "Venue"} occupancy={occ.occupancy} cap={occ.cap} warnPct={occ.warnPct} /> : null}
        </div>

        {gates.length || zones.length || sessions.length ? (
          <div className="grid gap-2 sm:grid-cols-3">
            {gates.length ? (
              <Select value={gate || "__all"} onValueChange={(v) => setGate(v === "__all" ? "" : v)}>
                <SelectTrigger aria-label="Gate" className="h-10 w-full bg-surface-card"><SelectValue placeholder="Gate" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">{limited ? "Pick a gate" : "Any gate"}</SelectItem>
                  {gates.map((g) => (
                    <SelectItem key={g.id} value={g.name}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {zones.length ? (
              <Select value={zone || "__all"} onValueChange={(v) => setZone(v === "__all" ? "" : v)}>
                <SelectTrigger aria-label="Zone" className="h-10 w-full bg-surface-card"><SelectValue placeholder="Zone" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">{limited && !gates.length ? "Pick a zone" : "Venue entrance"}</SelectItem>
                  {zones.map((z) => (
                    <SelectItem key={z.id} value={z.name}>{z.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {sessions.length ? (
              <Select value={sessionId || "__event"} onValueChange={(v) => setSessionId(v === "__event" ? "" : v)}>
                <SelectTrigger aria-label="Session" className="h-10 w-full bg-surface-card"><SelectValue placeholder="Session" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__event">Whole event</SelectItem>
                  {sessions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
        ) : null}

        {stopped ? (
          <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            {limited && !gates.length && !zones.length ? "Your access code's gates and zones aren't used at this event. Ask the organiser to change it under Staff Scanning Roles." : `${blockedMessage(stopped)}.`}
          </p>
        ) : null}

        {idTarget ? (
          <IdCheck
            row={idTarget.row}
            busy={!!busyId}
            onMatch={async () => {
              await act(idTarget.row, idTarget.method);
              setIdTarget(null);
            }}
            onCancel={() => setIdTarget(null)}
          />
        ) : null}

        {rules?.scanner?.qr === false ? (
          <p className="text-sm text-text-secondary">Scanning is switched off for this event. Search for the guest instead.</p>
        ) : (
          <QrScanner onDecode={onScan} paused={paused || !!idTarget} />
        )}

        <ScanFeedback
          feedback={feedback}
          onOverride={feedback?.override ? () => setOverrideTarget(feedback.override) : null}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(query);
          }}
          className="flex gap-2"
        >
          <IconInput
            icon={Search}
            wrapperClassName="flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, or ticket #"
            className="h-11 bg-surface-card"
          />
          <Button type="submit" disabled={searching} className="h-11 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
          </Button>
        </form>

        {searchNote ? <p className="text-xs text-text-tertiary">{searchNote}</p> : null}
        {rules?.scanner?.manual === false && results.length ? (
          <p className="text-xs text-text-tertiary">This event only admits guests by scanning their code. Search is for looking someone up.</p>
        ) : null}

        {showNoMatches ? (
          <div className="rounded-xl border border-dashed border-border bg-surface-subtle px-4 py-6 text-center text-sm text-text-secondary">
            No matches for &ldquo;{lastQuery}&rdquo;
          </div>
        ) : null}

        {results.length ? (
          <div className="space-y-2">
            {results.map((r) => (
              <div key={rowKey(r)} className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">
                    {r.name || "Unnamed"}
                    {r.partySize > 1 ? <span className="font-normal text-text-secondary"> · party of {r.partySize}</span> : null}
                  </p>
                  <p className="truncate text-xs text-text-secondary">
                    {r.ticketName ? `${r.ticketName} · ` : ""}{r.email || "No email"} · <span className="font-mono">{r.ticketCode}</span>
                  </p>
                  {r.seatLabel ? (
                    <p className="mt-1 flex items-start gap-1.5 text-sm font-medium text-foreground">
                      <Armchair className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
                      <span className="min-w-0 break-words">{r.seatLabel}</span>
                    </p>
                  ) : null}
                </div>
                {!r.admissible && !exitMode ? (
                  <span className="shrink-0 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                    {r.status}
                  </span>
                ) : exitMode ? (
                  r.checkedIn ? (
                    <Button
                      variant="outline"
                      className="h-10 shrink-0 border-border bg-transparent text-foreground hover:bg-surface-active"
                      disabled={busyId === rowKey(r)}
                      onClick={() => act(r, "manual")}
                    >
                      {busyId === rowKey(r) ? <Loader2 className="h-4 w-4 animate-spin" /> : <DoorOpen className="h-4 w-4" />}
                      Exit
                    </Button>
                  ) : (
                    <span className="shrink-0 text-sm text-text-tertiary">Not in</span>
                  )
                ) : r.checkedIn ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" /> In
                  </span>
                ) : rules?.scanner?.manual === false ? null : (
                  <Button
                    className="h-10 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90"
                    disabled={busyId === rowKey(r)}
                    onClick={() => start(r, "manual")}
                  >
                    {busyId === rowKey(r) ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <UserCheck className="h-4 w-4" />
                    )}
                    Admit
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <CapacityOverrideDialog
        target={overrideTarget}
        onOpenChange={(open) => !open && setOverrideTarget(null)}
        onConfirm={confirmOverride}
      />
    </RouteShell>
  );
}

export default function CheckinScannerPage() {
  const params = useParams();
  const eventId = Array.isArray(params?.eventId) ? params.eventId[0] : params?.eventId;
  useCheckinServiceWorker("checkin");

  return (
    <AccessGate eventId={eventId} title="Check-in scanner" require="canScan" codeType="staff">
      {({ code, role, exit }) => (
        <StaffEvent eventId={eventId} code={code}>
          {(event) => <Scanner eventId={eventId} code={code} role={role} exit={exit} event={event} />}
        </StaffEvent>
      )}
    </AccessGate>
  );
}
