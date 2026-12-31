import { toast } from "sonner";

import { isPlaygroundActive } from "@/lib/playground/mode";
import { updateRegistration } from "@/lib/supabase/registrations";

const AT_ONCE = 5;

// Puts refused guests back as they were in a screen's list.
export function restoreRows(list, originals) {
  const before = new Map(originals.map((r) => [r.id, r]));
  return list.map((r) => before.get(r.id) || r);
}

async function ask(path, id) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/registrations/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId: id }),
    });
    return await res.json();
  } catch (e) {
    console.error(`[registrations.${path}]`, e);
    return {};
  }
}

async function emailGuest(id) {
  const body = await ask("approval-email", id);
  return Boolean(body.ok || body.skipped);
}

// Someone who picked a ticket on the waiting list is charged or offered it by the server. "none" means there's no ticket, so
// they're simply confirmed here.
const promote = async (id) => (isPlaygroundActive() ? "none" : (await ask("promote", id)).outcome || "error");

// Moves guests to a new status, then emails everyone let in from the approval queue or the waitlist.
// `onSaved` gets each stored row; `undo` gets the guests whose change was refused.
export async function changeStatus(regs, status, { by = null, notify = true, onSaved, undo } = {}) {
  const failed = [];
  const unsent = [];
  const offered = [];
  const full = [];
  const refused = [];
  const kept = { offered, full, failed: refused };
  const queue = [...regs];
  const work = async () => {
    for (let reg = queue.shift(); reg; reg = queue.shift()) {
      if (status === "Confirmed" && reg.status === "Waitlisted") {
        const outcome = await promote(reg.id);
        if (outcome === "booked") onSaved?.({ ...reg, status, waitlistPosition: null });
        else if (outcome !== "none") (kept[outcome] || failed).push(reg);
        if (outcome !== "none") continue;
      }
      const patch = { status };
      if (reg.status === "Waitlisted") patch.waitlistPosition = null;
      if (reg.status === "Pending" && (status === "Confirmed" || status === "Declined")) {
        Object.assign(patch, { approvedBy: by, approvedAt: new Date().toISOString() });
      }
      const saved = await updateRegistration(reg.id, patch);
      if (!saved) {
        failed.push(reg);
        continue;
      }
      onSaved?.(saved);
      const letIn = status === "Confirmed" && (reg.status === "Pending" || reg.status === "Waitlisted");
      if (letIn && notify && reg.email && !(await emailGuest(reg.id))) unsent.push(reg);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));

  const people = (list) => (list.length === 1 ? list[0].name || "1 guest" : `${list.length} guests`);
  const stay = [...failed, ...offered, ...full, ...refused];
  const saved = regs.filter((r) => !stay.includes(r));
  if (stay.length) undo?.(stay);
  if (failed.length) toast.error(`Couldn't update ${people(failed)}. Please try again.`);
  if (full.length) toast.error(`There aren't enough places left for ${people(full)}. Refund an order or raise the capacity first.`);
  if (refused.length) toast.error(`The card of ${people(refused)} couldn't be charged, so they're still waiting.`);
  if (offered.length) toast.success(`${people(offered)} offered a place. They're confirmed once they've paid.`);
  if (saved.length) toast.success(`${people(saved)} moved to ${status}.`);
  if (unsent.length) toast.warning(`${people(unsent)} let in, but the email didn't send. Please contact them yourself.`);
  return { failed, unsent };
}
