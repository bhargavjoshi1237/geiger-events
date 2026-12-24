"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useConfirm } from "@/components/internal/shared/use_confirm";
import { giveSeats, holdOffSale, moveSeat, paintSeats, releaseFromHold, unpaintSeats } from "@/lib/supabase/seating";

import { emailOf, fallbackText, personOf, seatsWord, skippedText } from "./seat_state";
import { seatName, selectionTargets } from "./selection";
import { emailTickets } from "./tickets_email";

const swap = (list, item) =>
  item.id ? list.map((one) => (one.id === item.id ? item : one)) : [...list, { ...item, id: crypto.randomUUID() }];

// Every change the seats card can make, with what the organiser is told about it. `dialog` holds the questions it asks.
export function useSeatActions({ event, seating, tickets, patch, live, index, facts, chosen, clearChoice, reload }) {
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();

  const run = async (work) => {
    setBusy(true);
    const result = await work();
    setBusy(false);
    return result;
  };

  const settle = () => {
    clearChoice();
    reload();
  };

  const paint = async (level) => {
    const count = chosen.size;
    if (!(await run(() => paintSeats(event.id, level.id, selectionTargets(index, chosen))))) {
      toast.error("Couldn't paint those seats. Try again.");
      return;
    }
    toast.success(`${seatsWord(count)} painted ${level.name}.`);
    settle();
  };

  const clearLevel = async () => {
    const count = await run(() => unpaintSeats(event.id, [...chosen]));
    if (count === null) {
      toast.error("Couldn't take those seats out of their level. Try again.");
      return;
    }
    toast.success(`${seatsWord(count)} taken out of ${count === 1 ? "its" : "their"} level.`);
    settle();
  };

  const saveLevel = async (level) => {
    const ok = await patch({ levels: swap(facts.levels, level) });
    if (ok) toast.success(level.id ? `${level.name} saved.` : `${level.name} added. Choose seats, then paint them.`);
    return ok;
  };

  const saveHold = async (hold) => {
    const ok = await patch({ holds: swap(facts.holds, hold) });
    if (ok) toast.success(hold.id ? `${hold.name} saved.` : `${hold.name} added. Choose seats, then hold them.`);
    return ok;
  };

  const deleteLevel = async (level) => {
    const covered = facts.levelCounts.get(level.id);
    if (
      covered.seats &&
      !(await confirm({
        title: `Delete ${level.name}?`,
        description: [
          fallbackText({ index, seating, paint: live.paint, tickets, levelId: level.id }),
          covered.sold ? "Seats already sold keep their ticket and price." : "",
        ]
          .filter(Boolean)
          .join(" "),
        action: "Delete Level",
        destructive: true,
      }))
    )
      return;
    if (await run(() => patch({ levels: facts.levels.filter((one) => one.id !== level.id) }))) toast.success(`${level.name} deleted.`);
  };

  const deleteHold = async (hold) => {
    const seats = facts.seatsByHold.get(hold.id);
    if (
      seats.length &&
      !(await confirm({
        title: `Delete ${hold.name}?`,
        description: `${seatsWord(seats.length)} ${seats.length === 1 ? "is" : "are"} held under it. ${
          seats.length === 1 ? "It stays" : "They stay"
        } off sale as ${seats.length === 1 ? "a plain hold" : "plain holds"}.`,
        action: "Delete Hold",
        destructive: true,
      }))
    )
      return;
    const ok = await run(async () => {
      if (!(await patch({ holds: facts.holds.filter((one) => one.id !== hold.id) }))) return false;
      // Without its type a held seat already counts as a plain hold; this only tidies the record.
      if (seats.length) await holdOffSale(event.id, seats.map((seat) => seat.id), null);
      return true;
    });
    if (!ok) return;
    toast.success(`${hold.name} deleted.`);
    if (seats.length) reload();
  };

  const hold = async (type) => {
    const shown = { sold: 0, checkout: 0 };
    for (const id of chosen) {
      const status = facts.statusOf(index.seatById.get(id));
      if (status === "sold" || status === "given") shown.sold += 1;
      if (status === "checkout") shown.checkout += 1;
    }
    const result = await run(() => holdOffSale(event.id, [...chosen], type?.id ?? null));
    if (!result) {
      toast.error("Couldn't hold those seats. Try again.");
      return;
    }
    const description = skippedText(result.skipped, shown) || undefined;
    if (!result.held) toast.error("None of those seats could be held.", { description });
    else toast.success(type ? `${seatsWord(result.held)} held under ${type.name}.` : `${seatsWord(result.held)} held off sale.`, { description });
    settle();
  };

  const release = async () => {
    const held = [...chosen].filter((id) => facts.statusOf(index.seatById.get(id)) === "held");
    const count = await run(() => releaseFromHold(event.id, held));
    if (count === null) {
      toast.error("Couldn't put those seats back on sale. Try again.");
      return;
    }
    toast.success(`${seatsWord(count)} back on sale.`);
    settle();
  };

  const offerEmail = async ({ orderId, name, email, about }) => {
    if (!orderId || !email) return;
    const yes = await confirm({ title: "Email the ticket?", description: `Send ${name} ${about} at ${email}.`, action: "Send Email", cancel: "Not Now" });
    if (yes) await emailTickets(orderId);
  };

  // True once the seats are given; false leaves the form open to try again.
  const give = async (seatIds, form) => {
    const result = await run(() => giveSeats(event.id, seatIds, form));
    if (!result?.ok) {
      if (result?.reason === "taken") toast.error("Someone has just taken one of those seats, so nothing was given away.");
      else if (result?.reason === "unavailable") toast.error("One of those seats isn't on this map any more, so nothing was given away.");
      else toast.error("Couldn't give the seats away. Try again.");
      if (result) reload();
      return false;
    }
    toast.success(`${seatsWord(seatIds.length)} given to ${form.name}.`);
    settle();
    offerEmail({ orderId: result.orderId, name: form.name, email: form.email, about: seatIds.length === 1 ? "the ticket" : "the tickets" });
    return true;
  };

  // True when the move is over, whether it worked or can't; false leaves the organiser to pick another seat.
  const move = async (assignment, from, to) => {
    const who = personOf(assignment);
    const [fromName, toName] = [seatName(index, from), seatName(index, to)];
    const held = facts.statusOf(to) === "held";
    const under = facts.holdOf(to)?.name;
    const yes = await confirm({
      title: `Move ${who}?`,
      description: `From ${fromName} to ${toName}. ${fromName} goes back on sale${held ? ` and ${toName} comes off its hold${under ? ` (${under})` : ""}` : ""}. The ticket and price stay the same.`,
      action: "Move Seat",
    });
    if (!yes) return false;
    const result = await run(() => moveSeat(assignment.id, to.id));
    if (result === "ok") {
      toast.success(`${who} moved to ${toName}.`);
      reload();
      offerEmail({ orderId: assignment.orderId, name: who, email: emailOf(assignment), about: "the ticket with the new seat" });
      return true;
    }
    if (result === "taken") toast.error(`Someone has just taken ${toName}. Pick another seat.`);
    else if (result === "unavailable") toast.error(`${who} can't be moved to ${toName}. Check the seats and try again.`);
    else toast.error("Couldn't move them. Try again.");
    if (result) reload();
    return result === "unavailable";
  };

  return { busy, dialog, paint, clearLevel, saveLevel, saveHold, deleteLevel, deleteHold, hold, release, give, move };
}
