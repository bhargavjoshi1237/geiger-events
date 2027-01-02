"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarPlus, Check, ExternalLink, Loader2, Play, Radio, Users } from "lucide-react";

import { Button, LogoLoading, cn } from "@geiger/ui";
import { EmailSignIn } from "@/components/internal/screens/events/public_page/access/email_sign_in";
import { EmptyState } from "@/components/internal/shared/screen_kit";
import { breakoutTimer, formatCountdown } from "@/lib/live/timer";
import { untilText } from "@/lib/live/room_sales";
import { callJson } from "@/lib/messaging/post_json";
import { outline } from "./parts";
import { RoomOffers } from "./room_offers";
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
      <Button variant="ghost" className="h-11 px-2 text-text-secondary sm:h-9" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Everything Online</Button>
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-foreground">{item.name}</h2>
        <p className="text-sm text-text-secondary">{[SPOKEN[item.state], item.by, item.watching ? `${item.watching} watching` : ""].filter(Boolean).join(" · ")}</p>
      </div>
      {!state ? <div className="flex aspect-video items-center justify-center rounded-xl border border-border bg-surface-subtle"><LogoLoading size={48} label="Opening the room" /></div>
        : state.error ? <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-6 text-center"><p className="text-sm text-text-secondary">{state.error}</p><Button variant="outline" className={outline} onClick={() => { setState(null); setAttempt((n) => n + 1); }}>Try Again</Button></div>
          : <RoomPlayer player={state.player} title={item.name} captionsPath={`/e/${eventId}/watch/captions`} />}
      {item.round ? <Round round={item.round} /> : null}
      {item.description ? <p className="max-w-prose whitespace-pre-line text-sm text-text-secondary">{item.description}</p> : null}
    </div>
  );
}

const TRIES = 15;
const SETTLED = {
  returned: "We couldn't use your payment, because it's no longer available or you already had it. Your money is on its way back to you in full.",
  refunded: "This payment was refunded, so it's closed for you again.",
  late: "Your payment is still being confirmed. Please don't pay again. We'll email you as soon as it's ready, and it opens on this page.",
};

// Waits for a payment to be confirmed after the buyer comes back from paying, then hands over what they bought.
function useReturn(eventId, purchase, onDone) {
  const [note, setNote] = useState(purchase ? "waiting" : "");
  const { id, sessionId } = purchase || {};
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    let timer = null;
    const ask = async (attempt) => {
      const res = await callJson(`/e/${eventId}/watch/room`, { body: { action: "paid", id, sessionId } });
      if (!alive) return;
      if (res.status === "done") {
        setNote("");
        // Reloading the page later shouldn't ask about this payment again.
        window.history.replaceState(null, "", window.location.pathname);
        return onDone(res);
      }
      if (res.status && res.status !== "waiting") return setNote(res.status);
      if (attempt >= TRIES) return setNote("late");
      timer = setTimeout(() => ask(attempt + 1), 3000);
    };
    ask(1);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [eventId, id, sessionId, onDone]);
  return note;
}

// Everything online at one event: live rooms, webinars to register for, breakout rooms, broadcasts and recordings.
export function PublicWatch({ eventId, initial, videos, startRoom, purchase = null, signedIn, guest, email }) {
  const [data, setData] = useState({ items: initial, signedIn, guest, email });
  const [openId, setOpenId] = useState(startRoom);
  const [asking, setAsking] = useState(false);
  // What someone wanted to buy before they signed in: { id, kind }.
  const [wanted, setWanted] = useState(null);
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
  const received = useCallback((res) => {
    setData(res);
    setOpenId(res.roomId);
    const item = res.items.find((i) => i.id === res.roomId);
    toast.success(item?.need === "" && item.open ? "Payment received. You can watch now." : "Payment received. Come back to this page when it starts.");
  }, []);
  const note = useReturn(eventId, purchase, received);
  // The form sits at the top of the page.
  const signIn = (want = null) => {
    setWanted(want);
    setAsking(true);
    window.scrollTo({ top: 0 });
  };
  const pay = async (item, kind) => {
    if (!data.signedIn) return signIn({ id: item.id, kind });
    setBusy(`${item.id}:${kind}`);
    const res = await callJson(`/e/${eventId}/watch/room`, { body: { roomId: item.id, action: kind, shown: item.sale[kind].amount } });
    if (res.url) return window.location.assign(res.url);
    setBusy("");
    toast.error(res.error);
    refresh();
  };
  const done = async () => {
    const res = await refresh();
    if (res.error) return toast.error(res.error);
    setAsking(false);
    setWanted(null);
    const item = wanted && res.items.find((i) => i.id === wanted.id);
    if (item) return toast.success(item.need === "buy" ? `You're signed in. Press ${wanted.kind === "rent" ? "Rent" : "Buy"} to go on.` : "You're signed in, and you already have access to this.");
    toast.success(res.guest || res.items.some((i) => i.owned) ? "You're signed in." : `Signed in as ${res.email}. That address has no ticket or registration for this event.`);
  };
  const groups = useMemo(() => [["Live and coming up", items.filter((i) => !["On demand", "Replay"].includes(i.state))], ["Watch any time", items.filter((i) => ["On demand", "Replay"].includes(i.state))]].filter(([, list]) => list.length), [items]);

  if (open) return <OpenRoom key={open.id} eventId={eventId} item={open} onBack={() => setOpenId("")} />;
  const sold = items.some((i) => i.need === "buy");
  return (
    <div className="space-y-8">
      {note ? (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-4 text-sm text-foreground">
          {note === "waiting" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null}
          <p>{SETTLED[note] || "Confirming your payment. This takes a few seconds."}</p>
        </div>
      ) : null}
      {!data.signedIn && (sold || items.some((i) => i.need === "sign_in")) ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
          <p className="text-sm text-foreground">{wanted ? "Sign in first, so we know who it's for. You'll use this address to watch." : sold ? "Have a ticket or a membership, or paid already? Sign in with the address you used." : "Some of this is only for people with a ticket or registration."}</p>
          {asking ? <EmailSignIn eventId={eventId} onDone={done} /> : <Button className="h-11 sm:h-9" onClick={() => setAsking(true)}>Sign In With Your Email</Button>}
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
                    {i.owned?.until && inBrowser ? <span className="font-normal text-text-secondary">Rented until {untilText(i.owned.until)}</span> : null}
                    {["register", "buy"].includes(i.need) && i.left !== null && (i.left || i.full) ? <span className="font-normal text-text-secondary">{i.left ? `${i.left} places left` : "Full"}</span> : null}
                  </p>
                </div>
                {i.need === "buy" ? (i.full ? null : <RoomOffers sale={i.sale} busy={busy.startsWith(`${i.id}:`) ? busy.slice(i.id.length + 1) : ""} disabled={Boolean(busy)} onPay={(kind) => pay(i, kind)} />) : <Action item={i} busy={busy === i.id} onOpen={() => setOpenId(i.id)} onSignIn={() => signIn()} onRegister={(action) => register(i, action)} />}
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
  if (item.need === "sign_in") return <Button variant="outline" className={cn("h-11 sm:h-9", outline)} onClick={onSignIn}>Sign In To {item.kind === "webinar" ? "Register" : "Watch"}</Button>;
  if (item.need === "ticket") return <p className="text-xs text-text-secondary">For ticket holders</p>;
  if (item.need === "members") return <p className="text-xs text-text-secondary">For members</p>;
  if (item.need === "register") {
    if (item.external) return <Button asChild className="h-11 sm:h-9"><a href={item.external} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Register</a></Button>;
    return <Button className="h-11 sm:h-9" disabled={busy || item.left === 0} onClick={() => onRegister("register")}>{spin || <Check className="h-4 w-4" />} Register</Button>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.registered && !item.open ? <Button variant="ghost" className="h-11 text-text-secondary sm:h-9" disabled={busy} onClick={() => onRegister("leave")}>{spin} Cancel Registration</Button> : null}
      {item.calendar && !item.open ? <Button asChild variant="outline" className={cn("h-11 sm:h-9", outline)}><a href={`${BASE}${item.calendar}`}><CalendarPlus className="h-4 w-4" /> Add To Calendar</a></Button> : null}
      {item.open ? <Button className="h-11 sm:h-9" onClick={onOpen}><Play className="h-4 w-4" /> {["On demand", "Replay"].includes(item.state) ? "Watch" : "Join"}</Button> : <p className="text-xs text-text-secondary">{item.registered ? "You're registered. " : ""}{opens}</p>}
    </div>
  );
}
