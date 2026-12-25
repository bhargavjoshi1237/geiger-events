import { createHash, randomBytes } from "node:crypto";

import { adminClient } from "@/lib/supabase/admin";

// Server-only. A browser's place in a waiting room; the database only ever sees the token's hash.

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const isLineToken = (value) => typeof value === "string" && TOKEN.test(value);
export const newLineToken = () => randomBytes(32).toString("base64url");
export const lineHash = (token) => (isLineToken(token) ? createHash("sha256").update(token).digest("hex") : "");

async function call(name, args) {
  const { data, error } = await adminClient().rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

// Where this browser stands, or null when there is no such event.
export const visitLine = (eventId, token, join = false) => call("waiting_visit", { p_event: eventId, p_hash: lineHash(token), p_join: join });

export const leaveLine = (eventId, token) => call("end_waiting_visit", { p_event: eventId, p_hash: lineHash(token), p_outcome: "left" });

// True when the sale has no waiting room, or it's this browser's turn.
export const mayBuyNow = async (eventId, token) => (await call("may_buy_now", { p_event: eventId, p_hash: lineHash(token) })) === true;

// The order is booked, so the turn goes to the next buyer. It never throws: a turn also ends by itself.
export async function finishTurn(eventId, hash) {
  if (!hash) return;
  try {
    await call("end_waiting_visit", { p_event: eventId, p_hash: hash, p_outcome: "bought" });
  } catch (e) {
    console.error("[waiting_room.finish]", eventId, e);
  }
}

// Lets a buyer who is changing seats hold others while the sale has a waiting room.
export async function seatChangePass(eventId) {
  const token = newLineToken();
  await call("allow_seat_change", { p_event: eventId, p_hash: lineHash(token) });
  return token;
}
