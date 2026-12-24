import { createHmac, timingSafeEqual } from "node:crypto";

import { pageSecret } from "../events/page_access/cookie.js";
import { safeZone } from "../meetings/time.js";
import { fmtWhen } from "../push/server/time.js";
import { itemState, needOf, runtimeSeconds } from "./rooms.js";

// What a webinar's emails say and who may still get them. Pure apart from the signing key.

const sign = (id, key) => createHmac("sha256", key).update(`webinar-calendar|${String(id).toLowerCase()}`).digest("base64url").slice(0, 32);

// The address of a webinar's calendar file. Signed, because a webinar on a private event has no other way to be looked up.
export const calendarPath = (eventId, roomId, key = pageSecret()) => `/e/${eventId}/watch/calendar.ics?room=${roomId}&t=${sign(roomId, key)}`;

export function calendarSigned(roomId, token, key = pageSecret()) {
  const expected = Buffer.from(sign(roomId, key));
  const given = Buffer.from(String(token || ""));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// When a webinar ends: as set, else after its length, else an hour in.
export function webinarEnd(room) {
  const start = Date.parse(room.starts_at);
  const end = room.ends_at ? Date.parse(room.ends_at) : NaN;
  return new Date(end > start ? end : start + (runtimeSeconds(room.config?.duration) || 3600) * 1000).toISOString();
}

export function webinarWhen(room, event) {
  if (!room.starts_at) return "";
  const zone = safeZone(event?.timezone);
  return `${fmtWhen(new Date(room.starts_at), zone)} (${zone.replace(/_/g, " ")})`;
}

// The queue fills {{tags}} in, so an organizer's own curly braces are taken out of the title.
const title = (room) => String(room.name || "").replace(/[{}*[\]]/g, "").trim() || "the webinar";
const text = (body) => ({ type: "text", text: body });
const button = (label, url) => ({ type: "button", label, url });

// The message for one step, or null when there is nothing true to say.
export function webinarContent(step, { room, event, baseUrl, now = Date.now(), key }) {
  const name = title(room);
  const watch = `${baseUrl}/e/${event.id}/watch`;
  const when = webinarWhen(room, event);
  const at = String(event.name || "").replace(/[{}*[\]]/g, "").trim();
  const facts = text([when && `**When:** ${when}`, at && at !== name && `**Event:** ${at}`, room.config?.presenter && `**With:** ${String(room.config.presenter).replace(/[{}*[\]]/g, "")}`].filter(Boolean).join("\n"));
  if (step === "registered") {
    return { subject: `You're registered: ${name}`, greeting: true, blocks: [
      text(`You're registered for ${name}.`), facts,
      text(`It opens on the event's Watch page${when ? " 15 minutes before it starts" : ""}. Sign in there with this email address.`),
      button("Open the Watch page", watch),
      ...(when ? [text(`[Add it to your calendar](${baseUrl}${calendarPath(event.id, room.id, key)})`)] : []),
      text("Can't make it? Cancel your registration on the Watch page, so someone else can have the place."),
    ] };
  }
  if (step === "reminder") {
    if (!(Date.parse(room.starts_at) > now)) return null;
    return { subject: `Reminder: ${name}`, greeting: true, blocks: [text(`${name} starts soon.`), facts, text("The room opens 15 minutes before. Sign in with this email address to join."), button("Open the Watch page", watch)] };
  }
  if (step === "replay") {
    if (itemState(room, now)?.state !== "Replay") return null;
    return { subject: `Watch again: ${name}`, greeting: true, blocks: [text(`The replay of ${name} is ready.`), text("Sign in with this email address to watch it."), button("Watch the replay", `${watch}?room=${room.id}`)] };
  }
  return null;
}

// Why a message in the queue shouldn't leave any more: "" or a reason. `person` is null once the place is gone.
export function webinarSkip(step, { room, event, person, member = false, now = Date.now() }) {
  if (!room || !(step === "replay" ? ["Scheduled", "Live", "Ended"] : ["Scheduled", "Live"]).includes(room.status)) return "cancelled";
  if (!event || event.deleted_at || ["Draft", "Cancelled"].includes(event.status)) return "event_cancelled";
  if (!person) return "removed";
  if (step === "reminder" && !(Date.parse(room.starts_at) > now)) return "too_late";
  if (step === "replay" && itemState(room, now)?.state !== "Replay") return "cancelled";
  // The same question the Watch page asks before it lets someone in.
  return needOf(room, { signedIn: true, guest: person.holds, member, registered: true }) ? "no_ticket" : "";
}
