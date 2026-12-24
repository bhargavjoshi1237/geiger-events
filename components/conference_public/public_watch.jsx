"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarPlus, Check, ExternalLink, Loader2, Play, Radio, Users } from "lucide-react";

import { Button, LogoLoading, cn } from "@geiger/ui";
import { EmailSignIn } from "@/components/internal/screens/events/public_page/access/email_sign_in";
import { EmptyState } from "@/components/internal/shared/screen_kit";
import { breakoutTimer, formatCountdown } from "@/lib/live/timer";
import { callJson } from "@/lib/messaging/post_json";
import { outline } from "./parts";
import { RoomPlayer } from "./room_player";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const never = () => () => {};
// Times are in the visitor's own time zone, which only their browser knows, so the server leaves them out.
const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);
const SPOKEN = { Live: "On now", "Opening soon": "Starting soon", Scheduled: "Not started", "On demand": "Watch any time", Replay: "Replay" };

function Round({ round }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const timer = breakoutTimer({ config: { timerEndsAt: round.endsAt } }, now);
  if (!timer.running && !round.messages.length) return null;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
      {timer.running ? <p className="text-sm text-text-secondary">Time left <span className="ml-2 font-mono text-xl font-semibold tabular-nums text-foreground">{formatCountdown(timer.secondsRemaining)}</span></p> : null}
      {round.messages.length ? <ul className="space-y-1.5" aria-live="polite">{round.messages.map((m) => <li key={m.id} className="text-sm text-foreground">{m.body}</li>)}</ul> : null}
    </div>
  );
}

function OpenRoom({ eventId, item, onBack }) {
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    callJson(`/e/${eventId}/watch/room`, { body: { roomId: item.id, action: "open" } }).then((res) => alive && setState(res));
    return () => {
      alive = false;
    };
  }, [eventId, item.id, attempt]);
  const playing = Boolean(state?.player);
  useEffect(() => {
    if (!playing) return undefined;
    const sessionKey = crypto.randomUUID();
    const beat = (seconds) => callJson(`/e/${eventId}/watch/beat`, { body: { roomId: item.id, sessionKey, seconds } });
    beat(0);
    const timer = setInterval(() => beat(30), 30_000);
    return () => clearInterval(timer);
  }, [eventId, item.id, playing]);
  return (
    <div className="space-y-4">
      <Button variant="ghost" className="h-11 px-2 text-text-secondary sm:h-9" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Everything online</Button>
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-foreground">{item.name}</h2>
        <p className="text-sm text-text-secondary">{[SPOKEN[item.state], item.by, item.watching ? `${item.watching} watching` : ""].filter(Boolean).join(" · ")}</p>
      </div>
      {!state ? <div className="flex aspect-video items-center justify-center rounded-xl border border-border bg-surface-subtle"><LogoLoading size={48} label="Opening the room" /></div>
        : state.error ? <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-6 text-center"><p className="text-sm text-text-secondary">{state.error}</p><Button variant="outline" className={outline} onClick={() => { setState(null); setAttempt((n) => n + 1); }}>Try again</Button></div>
          : <RoomPlayer player={state.player} title={item.name} captionsPath={`/e/${eventId}/watch/captions`} />}
      {item.round ? <Round round={item.round} /> : null}
      {item.description ? <p className="max-w-prose whitespace-pre-line text-sm text-text-secondary">{item.description}</p> : null}
    </div>
  );
}

// Everything online at one event: live rooms, webinars to register for, breakout rooms, broadcasts and recordings.
export function PublicWatch({ eventId, initial, videos, startRoom, signedIn, guest, email }) {
  const [data, setData] = useState({ items: initial, signedIn, guest, email });
  const [openId, setOpenId] = useState(startRoom);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState("");
  const inBrowser = useInBrowser();
  const { items } = data;
  const open = items.find((i) => i.id === openId && !i.need && i.open);

  const refresh = useCallback(async () => {
    const res = await callJson(`/e/${eventId}/watch/room`, { method: "GET" });
    if (!res.error) setData(res);
    return res;
  }, [eventId]);
  // Rooms open and close while people wait on this page; a breakout round needs its clock sooner.
  const pace = open?.round ? 10_000 : 30_000;
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && refresh(), pace);
    return () => clearInterval(timer);
  }, [refresh, pace]);

  const register = async (item, action) => {
    setBusy(item.id);
    const res = await callJson(`/e/${eventId}/watch/room`, { body: { roomId: item.id, action } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setData(res);
    toast.success(action === "leave" ? "You're no longer registered." : "You're registered. Come back here when it starts.");
  };
  // The form sits at the top of the page.
  const signIn = () => {
    setAsking(true);
    window.scrollTo({ top: 0 });
  };
  const done = async () => {
    const res = await refresh();
    if (res.error) return toast.error(res.error);
    setAsking(false);
    toast.success(res.guest ? "You're signed in." : `Signed in as ${res.email}. That address has no ticket or registration for this event.`);
  };
  const groups = useMemo(() => [["Live and coming up", items.filter((i) => !["On demand", "Replay"].includes(i.state))], ["Watch any time", items.filter((i) => ["On demand", "Replay"].includes(i.state))]].filter(([, list]) => list.length), [items]);

  if (open) return <OpenRoom key={open.id} eventId={eventId} item={open} onBack={() => setOpenId("")} />;
  return (
    <div className="space-y-8">
      {!data.signedIn && items.some((i) => i.need === "sign_in") ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
          <p className="text-sm text-foreground">Some of this is only for people with a ticket or registration.</p>
          {asking ? <EmailSignIn eventId={eventId} onDone={done} /> : <Button className="h-11 sm:h-9" onClick={() => setAsking(true)}>Sign in with your email</Button>}
        </div>
      ) : null}
      {!items.length && !videos.length ? <EmptyState icon={Radio} title="Nothing online yet" description="Live rooms, webinars and recordings show up here once the organizer adds them." /> : null}
      {groups.map(([title, list]) => (
        <section key={title} className="space-y-3">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
            {list.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-4 p-4">
                {i.cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={i.cover} alt="" loading="lazy" className="aspect-video w-full rounded-lg object-cover ring-1 ring-border sm:w-36" />
                ) : null}
                <div className="min-w-0 flex-1 basis-56 space-y-1">
                  <p className="text-sm font-semibold text-foreground">{i.name}</p>
                  <p className="text-xs text-text-secondary">{[i.label, i.by, inBrowser ? when(i.startsAt) : "", i.duration].filter(Boolean).join(" · ")}</p>
                  <p className={cn("flex items-center gap-1.5 text-xs", i.state === "Live" ? "font-medium text-foreground" : "text-text-tertiary")}>
                    {i.state === "Live" ? <span className="h-1.5 w-1.5 rounded-full bg-foreground motion-safe:animate-pulse" aria-hidden /> : null}
                    {SPOKEN[i.state] || i.state}
                    {i.watching ? <span className="inline-flex items-center gap-1 font-normal text-text-secondary"><Users className="h-3 w-3" /> {i.watching}</span> : null}
                    {i.need === "register" && i.left !== null ? <span className="font-normal text-text-secondary">{i.left ? `${i.left} places left` : "Full"}</span> : null}
                  </p>
                </div>
                <Action item={i} busy={busy === i.id} onOpen={() => setOpenId(i.id)} onSignIn={signIn} onRegister={(action) => register(i, action)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {videos.length ? (
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-foreground">Videos</h2>
          <div className="grid gap-6 sm:grid-cols-2">
            {videos.map((v) => (
              <figure key={v.id} className="space-y-2">
                <RoomPlayer player={v.player} title={v.name} />
                <figcaption><p className="text-sm font-medium text-foreground">{v.name}</p>{v.description ? <p className="text-sm text-text-secondary">{v.description}</p> : null}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Action({ item, busy, onOpen, onSignIn, onRegister }) {
  const opens = !item.startsAt ? "Not open yet" : item.kind === "simulive" ? "Starts at the time shown" : "Opens 15 minutes before";
  const spin = busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null;
  if (item.need === "sign_in") return <Button variant="outline" className={cn("h-11 sm:h-9", outline)} onClick={onSignIn}>Sign in to {item.kind === "webinar" ? "register" : "watch"}</Button>;
  if (item.need === "ticket") return <p className="text-xs text-text-secondary">For ticket holders</p>;
  if (item.need === "members") return <p className="text-xs text-text-secondary">For members</p>;
  if (item.need === "register") {
    if (item.external) return <Button asChild className="h-11 sm:h-9"><a href={item.external} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Register</a></Button>;
    return <Button className="h-11 sm:h-9" disabled={busy || item.left === 0} onClick={() => onRegister("register")}>{spin || <Check className="h-4 w-4" />} Register</Button>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.registered && !item.open ? <Button variant="ghost" className="h-11 text-text-secondary sm:h-9" disabled={busy} onClick={() => onRegister("leave")}>{spin} Cancel registration</Button> : null}
      {item.calendar && !item.open ? <Button asChild variant="outline" className={cn("h-11 sm:h-9", outline)}><a href={`${BASE}${item.calendar}`}><CalendarPlus className="h-4 w-4" /> Add to calendar</a></Button> : null}
      {item.open ? <Button className="h-11 sm:h-9" onClick={onOpen}><Play className="h-4 w-4" /> {["On demand", "Replay"].includes(item.state) ? "Watch" : "Join"}</Button> : <p className="text-xs text-text-secondary">{item.registered ? "You're registered. " : ""}{opens}</p>}
    </div>
  );
}
