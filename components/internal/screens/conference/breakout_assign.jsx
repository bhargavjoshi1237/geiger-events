"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Send, Shuffle, Square, Timer, Users } from "lucide-react";

import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, LoadingArea } from "@geiger/ui";
import { SectionCard, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { conferenceApi } from "@/lib/supabase/conference";
import { breakoutTimer, formatCountdown } from "@/lib/live/timer";
import { callJson } from "@/lib/messaging/post_json";
import { roomsApi } from "@/lib/supabase/rooms";

// One breakout round: who sits in which room, one clock for all of them, and messages to every room. Guests see it on the event's Watch page.

const MODES = [
  { value: "balanced", label: "Spread people evenly" },
  { value: "sequential", label: "Fill each room in turn" },
];
const DURATIONS = [5, 10, 15, 25];

export function BreakoutAssign({ record }) {
  const { projectId } = useProject();
  const parentId = record?.config?.parentSessionId || "";

  const [siblings, setSiblings] = useState([]);
  const [parent, setParent] = useState(null);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [mode, setMode] = useState("balanced");
  const [minutes, setMinutes] = useState("10");
  const [broadcast, setBroadcast] = useState("");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const { confirm, dialog } = useConfirm();
  const [now, setNow] = useState(() => Date.now());

  // Every breakout room hanging off the same parent session, this one included.
  useEffect(() => {
    if (!parentId) return undefined;
    let alive = true;
    Promise.all([
      roomsApi.list(projectId, "breakout"),
      conferenceApi.get(parentId),
    ]).then(([rows, parentRow]) => {
      if (!alive) return;
      setSiblings((rows ?? []).filter((r) => r.config?.parentSessionId === parentId));
      setParent(parentRow ?? null);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, parentId, attempt, setLoadFailed]);

  // One second tick so the countdown moves without re-fetching the parent.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const timer = useMemo(() => breakoutTimer(parent, now), [parent, now]);
  const seats = useMemo(
    () => siblings.reduce((s, r) => s + (Number(r.config?.capacity) || 0), 0),
    [siblings],
  );
  const placed = useMemo(
    () => siblings.reduce((s, r) => s + (r._places || 0), 0),
    [siblings],
  );

  const call = async (name, body) => {
    setBusy(name);
    const res = await callJson("/api/conference/rooms", { body: { id: parentId, ...body } });
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return null;
    }
    return res;
  };
  const reload = async () => {
    const rows = await roomsApi.list(projectId, "breakout");
    if (rows) setSiblings(rows.filter((r) => r.config?.parentSessionId === parentId));
  };

  const runAssign = async () => {
    if (placed && !(await confirm({ title: "Place everyone again?", description: "People already in a room may be moved to another one.", action: "Place again" }))) return;
    const res = await call("assign", { action: "assign", mode });
    if (!res) return;
    setResult(res);
    await reload();
    toast.success(`Placed ${res.placed} of ${res.total} people.`);
  };
  const clearRooms = async () => {
    if (!(await confirm({ title: "Empty the rooms?", description: "Everyone loses their room and can choose one, until you place people again.", action: "Empty rooms", destructive: true }))) return;
    if (!(await call("clear", { action: "clear" }))) return;
    setResult(null);
    await reload();
  };

  // The clock and messages live on the session, so every room shows the same.
  const setTimer = async (length) => {
    const res = await call("timer", { action: "clock", minutes: length });
    if (!res) return;
    setParent((p) => ({ ...p, config: { ...(p?.config || {}), ...res.config } }));
    toast.success(length ? `Started: ${length} minutes.` : "Stopped.");
  };
  const sendBroadcast = async () => {
    const text = broadcast.trim();
    if (!text || !(await call("broadcast", { action: "say", text }))) return;
    setBroadcast("");
    toast.success("Every open room shows it within a few seconds.");
  };

  if (!parentId) {
    return (
      // No header — the section heading above already says "Rounds & roster".
      <p className="text-sm text-text-secondary">
        Choose a parent session under <span className="text-foreground">Facilitator &amp; session</span> and save. Rooms of the same session are filled and timed together.
      </p>
    );
  }

  if (loadFailed) return <LoadError what="the breakout rooms" onRetry={retryLoad} />;

  if (loading) {
    return (
      <LoadingArea panel label="Loading rooms" />
    );
  }

  return (
    <div className="space-y-6">
      <SectionCard
        bare
        title="Who sits where"
        description={`${siblings.length} ${siblings.length === 1 ? "room" : "rooms"} in this round, ${placed} ${placed === 1 ? "person" : "people"} placed${seats ? ` in ${seats} seats` : ""}. Places people signed up for the session, or everyone with a ticket when nobody signed up.`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger aria-label="Assignment mode" className="w-full sm:w-72">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={runAssign}
              disabled={busy === "assign" || !siblings.length}
            >
              {busy === "assign" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Shuffle className="h-4 w-4" />
              )}
              {placed ? "Place again" : "Place people"}
            </Button>
            {placed ? <Button variant="ghost" className="text-text-secondary" onClick={clearRooms} disabled={Boolean(busy)}>Empty rooms</Button> : null}
          </div>

          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {siblings.map((r) => {
              const count = r._places || 0;
              const cap = Number(r.config?.capacity) || 0;
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 bg-surface-card px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {r.name || "Untitled room"}
                      {r.id === record.id ? (
                        <span className="ml-2 text-xs text-text-tertiary">this room</span>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-text-secondary">
                      {r.config?.topic || r.config?.kind || "Breakout"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-sm text-text-secondary">
                    <Users className="h-3.5 w-3.5" />
                    {cap ? `${count} / ${cap}` : count}
                  </div>
                </div>
              );
            })}
          </div>

          {result?.leftCount ? (
            <p className="text-sm text-text-secondary">
              {result.leftCount} {result.leftCount === 1 ? "person" : "people"} didn&apos;t fit: {result.left.slice(0, 6).join(", ")}{result.leftCount > 6 ? ` and ${result.leftCount - 6} more` : ""}. Add seats or another room.
            </p>
          ) : null}
          <p className="text-xs text-text-secondary">Only rooms set to Open, In progress or Full are filled. Someone without a room sees none, unless a room places people by itself.</p>
        </div>
      </SectionCard>

      <SectionCard
        bare
        title="Round clock"
        description="One countdown shared by every room in this round."
        action={
          timer.running ? (
            <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCountdown(timer.secondsRemaining)}
            </span>
          ) : (
            <span className="text-sm text-text-tertiary">Not running</span>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Select value={minutes} onValueChange={setMinutes}>
            <SelectTrigger aria-label="Minutes" className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DURATIONS.map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {d} minutes
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setTimer(Number(minutes))}
            disabled={busy === "timer"}
          >
            <Timer className="h-4 w-4" /> Start round
          </Button>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => setTimer(0)}
            disabled={busy === "timer" || !timer.running}
          >
            <Square className="h-4 w-4" /> Stop
          </Button>
        </div>
      </SectionCard>

      <SectionCard
        bare
        title="Message every room"
        description="People see it next to their room within a few seconds."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={broadcast}
            onChange={(e) => setBroadcast(e.target.value)}
            placeholder="e.g. Five minutes left. Start wrapping up."
            className="flex-1 sm:min-w-64"
            onKeyDown={(e) => {
              if (e.key === "Enter") sendBroadcast();
            }}
          />
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={sendBroadcast}
            disabled={busy === "broadcast" || !broadcast.trim()}
          >
            {busy === "broadcast" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </Button>
        </div>
      </SectionCard>
      {dialog}
    </div>
  );
}

export default BreakoutAssign;
