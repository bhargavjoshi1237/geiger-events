import { toEmbed } from "../video-embed.js";
import { normalizeAccess } from "./access.js";
import { isOpenToAttendees, resolveRoomState } from "./state.js";

// What a guest sees on an event's Watch page. Pure: no database, no clock of its own.

const MEETING_HOSTS = [["zoom.us", "Zoom"], ["zoom.com", "Zoom"], ["meet.google.com", "Google Meet"], ["teams.microsoft.com", "Microsoft Teams"], ["teams.live.com", "Microsoft Teams"], ["webex.com", "Webex"], ["whereby.com", "Whereby"], ["meet.jit.si", "Jitsi"]];
const FILE = /\.(mp4|webm|ogg|ogv|mov|m4v|mp3|m4a|wav)$/i;

// "42:15" or "1:02:03" or "45 min" in seconds; 0 when it can't be read.
export function runtimeSeconds(value) {
  const text = String(value || "").trim();
  if (/^\d{1,3}(:\d{2}){1,2}$/.test(text)) return text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  const minutes = /^(\d{1,4})\s*(m|min|mins|minutes)\b/i.exec(text);
  return minutes ? Number(minutes[1]) * 60 : 0;
}

// How to show a link: inside the page, as a video file, or as a button that opens the service it belongs to.
export function roomPlayer(raw, { startAt = 0, captions = false } = {}) {
  const embed = toEmbed(raw);
  if (embed.type === "none" || !/^https?:/i.test(embed.src)) return { type: "none", src: "" };
  const url = new URL(embed.src);
  const meeting = MEETING_HOSTS.find(([host]) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  if (meeting) return { type: "link", src: url.href, label: `Join on ${meeting[1]}` };
  if (embed.type === "video") return FILE.test(url.pathname) ? { type: "video", src: url.href, startAt } : { type: "link", src: url.href, label: `Open on ${url.hostname.replace(/^www\./, "")}` };
  const youtube = url.hostname.includes("youtube");
  if (youtube && startAt) url.searchParams.set("start", String(Math.floor(startAt)));
  if (youtube && captions) url.searchParams.set("cc_load_policy", "1");
  if (startAt) url.searchParams.set("autoplay", "1");
  if (startAt && url.hostname.includes("vimeo")) url.hash = `t=${Math.floor(startAt)}s`;
  return { type: "iframe", src: url.href };
}

// Where a scheduled film is: before it starts, playing as if live, or free to watch. Without a length it counts as live for two hours.
export function premiere(item, now = Date.now()) {
  const start = item.starts_at ? Date.parse(item.starts_at) : NaN;
  if (item.config?.mode !== "On-demand" && !Number.isFinite(start) && item.status === "Scheduled") return { state: "Scheduled", open: false, startAt: 0 };
  if (item.config?.mode === "On-demand" || !Number.isFinite(start)) return { state: "On demand", open: true, startAt: 0 };
  if (now < start) return { state: "Scheduled", open: false, startAt: 0, secondsUntilStart: Math.round((start - now) / 1000) };
  const played = Math.floor((now - start) / 1000);
  return played < (runtimeSeconds(item.config?.duration) || 7200) ? { state: "Live", open: true, startAt: played } : { state: "On demand", open: true, startAt: 0 };
}

// Breakout rooms hold the people of one session, so they aren't sold.
export const SOLD_ALONE = ["room", "webinar", "simulive", "recording"];
const HIDDEN = { room: ["Ended"], webinar: ["Draft", "Cancelled"], breakout: ["Draft", "Closed"], simulive: ["Draft", "Ended"], recording: ["Draft", "Processing"] };

// The state of one room or film, or null when guests shouldn't see it at all.
export function itemState(item, now = Date.now()) {
  if (HIDDEN[item.module]?.includes(item.status)) return null;
  const c = item.config || {};
  if (item.module === "recording") return c.videoUrl ? { state: "On demand", open: true, startAt: 0, source: c.videoUrl } : null;
  if (item.module === "simulive") return c.videoUrl ? { ...premiere(item, now), source: c.videoUrl } : null;
  if (item.module === "room" && (c.kind === "On-site" || (item.status === "Offline" && !item.starts_at && !c.manualState))) return null;
  const live = resolveRoomState({ startsAt: item.starts_at, endsAt: item.ends_at, config: c }, now);
  // A webinar marked Ended is over even without an end time, so its replay can show.
  const ended = live.state === "Ended" || (item.status === "Ended" && c.manualState !== "Live");
  if (ended) return item.module === "webinar" && c.replayUrl ? { state: "Replay", open: true, startAt: 0, source: c.replayUrl } : null;
  const byHand = live.state === "Manual" && ["Live", "Open", "In progress", "Full"].includes(item.status);
  return { state: byHand ? "Live" : live.state === "Manual" ? "Scheduled" : live.state, open: byHand || isOpenToAttendees(live.state), startAt: 0, secondsUntilStart: live.secondsUntilStart, source: c.watchUrl || c.joinUrl || "" };
}

// What one room or film costs on its own: { buy, rent, days } in whole currency units, or null when it isn't sold. `state` is itemState()'s answer.
export function saleOf(item, state, now = Date.now()) {
  const c = item.config || {};
  const access = normalizeAccess(c.access);
  if (!SOLD_ALONE.includes(item.module) || !state || (state.open && !state.source) || (item.module === "recording" && c.public === true)) return null;
  // Another site lets people into this webinar, so a payment here would open nothing.
  if (!state.open && !state.source && c.registrationUrl) return null;
  const buy = access.purchase.enabled && access.purchase.price > 0 ? access.purchase.price : 0;
  const days = Math.min(365, Math.max(1, Math.round(access.rental.days)));
  // Days start counting at the payment or the start, so something without either open doors or a start time can't be rented yet.
  const rent = access.rental.enabled && access.rental.price > 0 && (state.open || Date.parse(item.starts_at) > now) ? access.rental.price : 0;
  return buy || rent ? { buy, rent, days } : null;
}

// Who may open it: "" when this person may, else what is missing. `who` = { staff, signedIn, guest, member, bought, sold, registered, room }.
export function needOf(item, who) {
  if (who.staff) return "";
  const c = item.config || {};
  const access = normalizeAccess(c.access);
  const everyone = item.module === "recording" ? c.public === true || access.everyone : access.everyone;
  const inside = who.member || who.bought || (access.free && (everyone || who.guest));
  if (!inside) return who.sold ? "buy" : who.signedIn ? (access.free ? "ticket" : "members") : "sign_in";
  if (item.module === "webinar" && c.requiresRegistration !== false && !who.registered) return who.signedIn ? "register" : "sign_in";
  if (item.module === "breakout" && who.room !== undefined && who.room !== item.id) return who.signedIn ? "other_room" : "sign_in";
  return "";
}

// Events a room or film belongs to directly.
export const eventIdsOf = (config) => (Array.isArray(config?.eventIds) ? config.eventIds : [config?.eventId]).filter(Boolean);

// Notes on live and breakout rooms are the team's own, so guests get the text written for them.
export const guestText = (item) => String((["room", "breakout"].includes(item.module) ? item.config?.about : item.config?.description) || "").trim().slice(0, 4000);
