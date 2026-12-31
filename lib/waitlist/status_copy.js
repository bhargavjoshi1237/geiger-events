import { money } from "../guest_emails/copy.js";
import { safeZone } from "../meetings/time.js";
import { fmtWhen } from "../push/server/time.js";

const NOTES = {
  charge_failed: "A place opened up, but your bank refused the charge, so it went to the next person. You haven't been charged.",
  hold_ended: "No place opened up in time, so your card was let go. You haven't been charged.",
  released: "Your card was let go. You haven't been charged.",
};

// What a guest's own waitlist page says for the place the server described. Pure.
export function statusCopy(place, event) {
  const zone = safeZone(event?.timezone);
  const at = (time) => (time ? `${fmtWhen(new Date(time), zone)} (${zone.replace(/_/g, " ")})` : "");
  const amount = place.amount > 0 ? money(place.amount, place.currency) : "";
  const facts = [
    ["Ticket", `${place.quantity} × ${place.ticket}`],
    [place.state === "held" ? "On hold" : "Price", amount || "Free"],
    ["Email", place.email],
  ];

  if (place.state === "held") {
    return {
      title: "Your card is on hold",
      text: `You haven't been charged. If a place opens up, we charge your card and email your tickets right away. If not, your card is let go${place.holdUntil ? ` on ${at(place.holdUntil)}` : ""}.`,
      facts: [["Place in line", place.place], ...facts],
      action: { id: "release", label: "Let My Card Go" },
      canLeave: true,
    };
  }
  if (place.state === "taking") {
    return { title: "A place opened up", text: "We're booking your tickets now. This page updates by itself.", facts };
  }
  if (place.state === "offered") {
    return {
      title: "A place opened up for you",
      text: `We're keeping it for you until ${at(place.offerUntil)}. After that it goes to the next person in line.`,
      facts,
      action: { id: "claim", label: amount ? `Pay ${amount}` : "Get My Tickets", main: true },
      canLeave: true,
    };
  }
  if (place.state === "booked") {
    return { title: "You're going", text: "Your place is booked. We've sent your tickets to your email address.", facts };
  }
  if (place.state === "lapsed") {
    return {
      title: "Your offer has ended",
      text: "The time to claim your place ran out, so it went to the next person in line. You can join the waitlist again from the event page.",
      facts,
    };
  }
  if (place.state === "left") {
    return { title: "You're not on the waitlist", text: "You've left the line. You can join again from the event page while the event is sold out.", facts: [] };
  }

  const news = NOTES[place.note] ? `${NOTES[place.note]} ` : "";
  const waiting = {
    title: place.place ? `You're number ${place.place} in line` : "You're on the waitlist",
    facts,
    canLeave: true,
  };
  if (place.canHold) {
    return {
      ...waiting,
      text: `${news}Put your card on hold and your tickets are booked as soon as a place opens up. You're only charged if you get one. If not, your card is let go on ${at(place.holdEnds)}.`,
      action: { id: "hold", label: `Hold ${amount} On My Card`, main: true },
    };
  }
  const range = place.holdFirst ? ` The first ${place.holdFirst} people in line can put a card on hold to get a place right away. We'll email you if you become one of them.` : "";
  return { ...waiting, text: `${news}We'll email you if a place opens up.${range}` };
}
