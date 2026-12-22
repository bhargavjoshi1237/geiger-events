import { toast } from "sonner";

import { updateRegistration } from "@/lib/supabase/registrations";

const AT_ONCE = 5;

// Puts refused guests back as they were in a screen's list.
export function restoreRows(list, originals) {
  const before = new Map(originals.map((r) => [r.id, r]));
  return list.map((r) => before.get(r.id) || r);
}

async function emailGuest(id) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/registrations/approval-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId: id }),
    });
    const body = await res.json().catch(() => ({}));
    return Boolean(body.ok || body.skipped);
  } catch (e) {
    console.error("[registrations.emailGuest]", e);
    return false;
  }
}

// Moves guests to a new status, then emails everyone let in from the approval queue or the waitlist.
// `onSaved` gets each stored row; `undo` gets the guests whose change was refused.
export async function changeStatus(regs, status, { by = null, notify = true, onSaved, undo } = {}) {
  const failed = [];
  const unsent = [];
  const queue = [...regs];
  const work = async () => {
    for (let reg = queue.shift(); reg; reg = queue.shift()) {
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
  const saved = regs.filter((r) => !failed.includes(r));
  if (failed.length) {
    undo?.(failed);
    toast.error(`Couldn't update ${people(failed)}. Please try again.`);
  }
  if (saved.length) toast.success(`${people(saved)} moved to ${status}.`);
  if (unsent.length) toast.warning(`${people(unsent)} let in, but the email didn't send. Please contact them yourself.`);
  return { failed, unsent };
}
