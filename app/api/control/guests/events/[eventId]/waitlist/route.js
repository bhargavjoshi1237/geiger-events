import { REGISTRATIONS } from "@/lib/control/guests/access";
import { parsePromoteCount, sortWaitlist, waitlistView } from "@/lib/control/guests/views";
import { withControl } from "@/lib/control/http";
import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { eventScope, must, readJson } from "@/lib/control/scope";
import { ApiError } from "@/lib/staff_access/errors";
import { promoteGuest } from "@/lib/waitlist/serve";

async function waitlist(db, eventId) {
  const rows = must(
    await db.from("registrations").select("id,name,email,party_size,waitlist_position,created_at").eq("event_id", eventId).eq("status", "Waitlisted").is("deleted_at", null).limit(2000),
    "waitlist.list",
  );
  return sortWaitlist(rows).map(waitlistView);
}

export async function GET(request, { params }) {
  const { eventId } = await params;
  return withControl(request, async (ctx) => {
    const scope = await eventScope(ctx, eventId, REGISTRATIONS, { also: [CONTROL_CAPABILITIES.edit] });
    return { waitlist: await waitlist(scope.db, eventId), canPromote: Boolean(scope.allowed[CONTROL_CAPABILITIES.edit]) };
  });
}

// Someone added by hand has no ticket to charge or offer, so they're simply confirmed.
async function promote(db, id) {
  const outcome = await promoteGuest(id);
  if (outcome !== "none") return outcome;
  must(await db.from("registrations").update({ status: "Confirmed", waitlist_position: null }).eq("id", id).eq("status", "Waitlisted"), "waitlist.promote");
  return "confirmed";
}

// POST { count } — lets in the next N people: a held card is charged, a paid ticket is offered, anyone else is confirmed.
export async function POST(request, { params }) {
  const { eventId } = await params;
  return withControl(request, async (ctx) => {
    const count = parsePromoteCount(await readJson(request));
    const scope = await eventScope(ctx, eventId, REGISTRATIONS, { also: [CONTROL_CAPABILITIES.edit] });
    if (!scope.allowed[CONTROL_CAPABILITIES.edit]) throw new ApiError("forbidden", 403, "Your role can't confirm people from the waitlist.");
    let promoted = 0;
    for (const guest of (await waitlist(scope.db, eventId)).slice(0, count)) {
      const outcome = await promote(scope.db, guest.id);
      if (["booked", "offered", "confirmed"].includes(outcome)) promoted++;
      if (outcome === "full") break;
    }
    return { promoted, waitlist: await waitlist(scope.db, eventId), canPromote: true };
  });
}
