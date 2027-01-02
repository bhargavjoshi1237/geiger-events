import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";
import { releaseOrderSeats } from "./seating";
import { releaseOrderBooths } from "./expo";
import { orderBreakdown } from "@/lib/orders/breakdown";
import { orderLines } from "@/lib/orders/lines";

// Data-access layer for ticket orders / registrations. Talks to the
// public.flow_event_orders table and the flow_buy_ticket() RPC. Pure: validate,
// console.error on failure, return a plain result object — never throw, never
// toast (the checkout UI owns UX).

// Purchase `quantity` of `ticket` for an event. The RPC records the order and
// bumps the event's sold/revenue atomically (with an oversell guard), returning
// the new tallies. `addons` is the per-ticket add-on total from chosen offerings
// (folded into the order total as (price + addons) × qty); `selections` is the
// readable record of those choices, stored on the order's metadata. Without
// Supabase configured we resolve a local "ok" so the demo checkout completes.
// Server-only: the buy_* functions refuse browser roles, so pass the service-role `client`.
export async function buyTicket({
  eventId,
  name,
  email,
  ticket,
  // The tier's stable id (when a real editor-configured tier was chosen). Drives
  // the RPC's per-tier inventory guard; null for synthesized/untiered tickets.
  ticketId = null,
  price,
  quantity,
  addons = 0,
  selections = null,
  // Conditional purchasables the buyer chose (readable records) + the booked
  // slot, both stored on the order metadata. slotId drives the RPC's per-slot
  // inventory guard (like ticketId does per tier).
  purchasables = null,
  slot = null,
  slotId = null,
  // A discount code the buyer applied. The RPC re-validates it against the
  // event's attached coupons and reduces the total authoritatively.
  discountCode = null,
  // A one-off donation added to the order total (once, not × qty). The RPC
  // records it authoritatively on the order metadata.
  donation = 0,
  // Group purchasing: one { name, email } per seat. When present the RPC fans
  // this one payment out into a separate order row per attendee (each email-keyed
  // so it lands in that attendee's own portal), sharing a groupId.
  attendees = null,
  // A bundle id (metadata.bundles[].id). The RPC prices from the bundle and
  // decrements each included ticket's inventory.
  bundleId = null,
  // An access code for a gated (hidden) ticket. The RPC re-validates it against
  // metadata.accessCodes before allowing the purchase.
  accessCode = null,
  // Assigned seating: the specific chairs the buyer holds, plus the token that
  // proves the holds are theirs. When present the purchase routes through
  // buy_seats, which validates the holds, delegates the money/inventory work to
  // buy_ticket, and writes one seat_assignments row per seat — all atomically.
  seatIds = null,
  seatToken = null,
  // An order that mixes ticket types: [{ ticketId, name, qty, price, seatIds }], covering exactly `seatIds`.
  // Then `price` is only the average, and buy_ticket prices and counts each line itself.
  lines = null,
  // Exhibitor booths: the same arrangement as seats, routed through buy_booths.
  // A purchase is either seated or boothed, never both — an exhibitor buying a
  // stand and a delegate buying a chair are two different orders.
  boothIds = null,
  boothToken = null,
  stripeSessionId = null,
  stripePaymentIntentId = null,
  // What the server priced: bookingQuote(). The order records exactly this.
  quote = null,
  // Ties the order to the ticket answers that were saved before it existed.
  clientRef = null,
}, { client } = {}) {
  const qty = Math.max(1, Number(quantity) || 1);
  if (!eventId) {
    return { ok: false, error: "Missing event." };
  }
  if (!isSupabaseConfigured()) {
    return { ok: true, orderId: null, local: true };
  }
  try {
    const sb = client || createClient();
    const meta = {};
    if (selections) meta.offerings = selections;
    // Record the tier id, not just its name: inventory entitlement matches on
    // the stable id, so renaming a tier can't strand a buyer's entitlement.
    const mixed = Array.isArray(lines) && lines.length > 1;
    if (mixed) meta.lines = lines.map(({ ticketId: id, name: label, qty: count, price: each, seatIds: ids }) => ({ ticketId: String(id), name: label, qty: count, price: each, seatIds: ids }));
    else if (ticketId != null) meta.tierId = String(ticketId);
    if (Array.isArray(purchasables) && purchasables.length) meta.purchasables = purchasables;
    if (slot) meta.slot = slot;
    if (quote) meta.quote = quote;
    if (clientRef) meta.clientRef = String(clientRef);
    const args = {
      p_event_id: eventId,
      p_name: name || "",
      p_email: email || "",
      p_ticket: ticket || "General Admission",
      p_price: Number(price) || 0,
      p_qty: qty,
      p_addons: Number(addons) || 0,
      p_meta: meta,
      p_stripe_session_id: stripeSessionId || null,
      p_stripe_payment_intent_id: stripePaymentIntentId || null,
      p_tier_id: !mixed && ticketId != null ? String(ticketId) : null,
    };
    // Only send the newer params when used so plain checkouts resolve against the
    // base RPC signature without needing the newer migrations.
    if (slotId != null) args.p_slot_id = String(slotId);
    if (discountCode) args.p_discount_code = String(discountCode);
    if (Number(donation) > 0) args.p_donation = Number(donation);
    if (Array.isArray(attendees) && attendees.length) args.p_attendees = attendees;
    if (bundleId) args.p_bundle_id = String(bundleId);
    if (accessCode) args.p_access_code = String(accessCode);

    // Seated purchases go through buy_seats: the quantity is the number of seat ids, and the token shows whose holds they were.
    const seated = (Array.isArray(seatIds) && seatIds.length > 0) || Boolean(seatToken);
    // Booth purchases work identically through buy_booths — quantity is the
    // number of stalls, and the token resolves them on the Stripe return trip.
    const boothed =
      !seated && ((Array.isArray(boothIds) && boothIds.length > 0) || Boolean(boothToken));
    let data;
    let error;
    if (seated) {
      const { p_qty: _qty, ...seatArgs } = args;
      ({ data, error } = await sb.rpc("buy_seats", {
        ...seatArgs,
        p_seat_ids: Array.isArray(seatIds) ? seatIds : [],
        p_seat_token: seatToken || null,
      }));
    } else if (boothed) {
      const { p_qty: _qty, ...boothArgs } = args;
      ({ data, error } = await sb.rpc("buy_booths", {
        ...boothArgs,
        p_booth_ids: Array.isArray(boothIds) ? boothIds : [],
        p_booth_token: boothToken || null,
      }));
    } else {
      ({ data, error } = await sb.rpc("buy_ticket", args));
    }
    if (error) {
      console.error("[orders.buy]", error.message);
      return { ok: false, error: error.message };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { ok: false, error: "No response." };
    return {
      ok: Boolean(row.ok),
      orderId: row.order_id ?? null,
      sold: row.sold,
      capacity: row.capacity,
      remaining: row.remaining,
      // false when this call re-hit an existing stripe_session_id instead of
      // inserting — lets a return-page verify skip re-sending a confirmation.
      created: row.created !== false,
      // ok=false with a row means the oversell guard tripped (sold out).
      soldOut: row.ok === false,
    };
  } catch (e) {
    console.error("[orders.buy]", e);
    return { ok: false, error: String(e) };
  }
}

// Older orders don't name their currency, so the event's comes along.
const ORDER_SELECT = "*, event:events(currency:metadata->payments->>currency)";

// Orders for an event, newest first (for the organizer's registrations view).
export async function listOrders(eventId, { client } = {}) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const sb = client || createClient();
    const query = () => sb.from("event_orders").select(ORDER_SELECT).eq("event_id", eventId).order("created_at", { ascending: false });
    const { data, error } = await selectAll(() => query().order("id"));
    if (error) {
      console.error("[orders.list]", error.message);
      return null;
    }
    return (data || []).map(normalizeOrder);
  } catch (e) {
    console.error("[orders.list]", e);
    return null;
  }
}

// All orders in a project, newest first — powers the cross-event Orders list on
// the Tickets → Orders & Attendees screen. event_orders carries a denormalized
// project_id (stamped by buy_ticket / zz_project_access.sql).
export async function listProjectOrders(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() =>
      sb.from("event_orders").select(ORDER_SELECT).eq("project_id", projectId).order("created_at", { ascending: false }).order("id"),
    );
    if (error) {
      console.error("[orders.listProject]", error.message);
      return null;
    }
    return (data || []).map(normalizeOrder);
  } catch (e) {
    console.error("[orders.listProject]", e);
    return null;
  }
}

// Derive the operational display status the Orders cockpit renders, from the
// stored status + refund/cancel lifecycle. Disputes are tracked separately (the
// Disputes screen), so they don't factor in here.
export function deriveOrderStatus(row) {
  if (row?.cancelled_at) return "Cancelled";
  const total = Number(row?.total ?? 0);
  const refunded = Number(row?.refunded_total ?? 0);
  if (refunded > 0 && refunded >= total && total > 0) return "Refunded";
  if (refunded > 0) return "Partially refunded";
  return "Paid";
}

// A single order by id (for the detail drawer / deep-link).
export async function getOrder(id) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("event_orders")
      .select(ORDER_SELECT)
      .eq("id", id)
      .maybeSingle();
    if (error) {
      console.error("[orders.get]", error.message);
      return null;
    }
    return normalizeOrder(data);
  } catch (e) {
    console.error("[orders.get]", e);
    return null;
  }
}

// Cancel an order — stamps cancelled_at and logs a timeline entry. Does not move
// money; pair with a refund when the buyer is owed one.
export async function cancelOrder(id, { actor = "" } = {}) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("event_orders")
      .update({ cancelled_at: new Date().toISOString(), status: "cancelled" })
      .eq("id", id)
      .select("project_id")
      .single();
    if (error) {
      console.error("[orders.cancel]", error.message);
      return false;
    }
    await sb.from("order_events").insert({
      order_id: id,
      project_id: data?.project_id ?? null,
      type: "cancelled",
      summary: "Order cancelled",
      actor: actor || "",
    });
    // Its tickets, seats and booths go back on sale; the waiting list gets them first.
    await releaseOrderSeats(id);
    await releaseOrderBooths(id);
    const { error: restockError } = await sb.rpc("restock_order", { p_order_id: id, p_actor: actor || "" });
    if (restockError) console.error("[orders.restock]", restockError.message);
    return true;
  } catch (e) {
    console.error("[orders.cancel]", e);
    return false;
  }
}

// camelCase editor field → snake_case column, for the order edit screen.
const ORDER_EDIT_FIELDS = {
  name: "buyer_name",
  email: "buyer_email",
  ticket: "ticket_name",
  price: "ticket_price",
  quantity: "quantity",
  total: "total",
  status: "status",
  stripeSessionId: "stripe_session_id",
  stripePaymentIntentId: "stripe_payment_intent_id",
};

// Correct an order's details after checkout (wrong email, a comped ticket, a
// Stripe reference a webhook missed). Only the keys present in `patch` are
// written; `note` is merged into the metadata bag, which several features
// share, so it is read-modify-written rather than overwritten. Refunds and
// cancellations deliberately aren't here — they go through issueRefund /
// cancelOrder so the ledger and timeline keep their entries.
export async function updateOrder(id, patch = {}) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const row = {};
    for (const [key, column] of Object.entries(ORDER_EDIT_FIELDS)) {
      if (patch[key] === undefined) continue;
      if (key === "quantity") row[column] = Math.max(1, Math.round(Number(patch[key]) || 1));
      else if (key === "price" || key === "total") row[column] = Number(patch[key]) || 0;
      else row[column] = String(patch[key] ?? "");
    }
    if (!Object.keys(row).length && patch.note === undefined) return true;

    if (Object.keys(row).length) {
      let write = sb.from("event_orders").update(row).eq("id", id);
      // A mixed order's tickets belong to its lines and seats, so only an order without lines can have them edited.
      const editsTicket = ["ticket", "price", "quantity"].some((key) => patch[key] !== undefined);
      if (editsTicket) write = write.is("metadata->>lines", null);
      const { data: saved, error } = await write.select("id");
      if (error || !saved?.length) {
        console.error("[orders.update]", error?.message || "Order not found, or its tickets can't be edited");
        return false;
      }
    }
    if (patch.note !== undefined) {
      const { data, error: metaError } = await sb
        .from("event_orders")
        .select("metadata")
        .eq("id", id)
        .maybeSingle();
      if (metaError) {
        console.error("[orders.update.metadata]", metaError.message);
        return false;
      }
      const current =
        data?.metadata && typeof data.metadata === "object" ? data.metadata : {};
      const { error: writeError } = await sb
        .from("event_orders")
        .update({ metadata: { ...current, note: patch.note } })
        .eq("id", id);
      if (writeError) {
        console.error("[orders.update.metadata]", writeError.message);
        return false;
      }
    }
    return true;
  } catch (e) {
    console.error("[orders.update]", e);
    return false;
  }
}

export function normalizeOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    projectId: row.project_id ?? null,
    name: row.buyer_name ?? "",
    email: row.buyer_email ?? "",
    ticket: row.ticket_name ?? "",
    // Ticket by ticket: one line, unless the order mixes ticket types.
    lines: orderLines(row),
    price: Number(row.ticket_price ?? 0),
    quantity: row.quantity ?? 1,
    total: Number(row.total ?? 0),
    refundedTotal: Number(row.refunded_total ?? 0),
    currency: String(row.metadata?.currency || row.event?.currency || "usd").toLowerCase(),
    // { inclusive, amount, lines } as charged; null when no tax applied.
    tax: row.metadata?.tax ?? null,
    member: row.metadata?.member ?? null,
    quantityPrice: row.metadata?.quantityPrice ?? null,
    // What the total is made of: { items, tax }.
    breakdown: orderBreakdown(row),
    // What the card was charged when the buyer paid in another currency.
    charge: row.metadata?.charge ?? null,
    plan: row.metadata?.plan ?? null,
    clientRef: row.metadata?.clientRef ?? null,
    // Sold at the door or a kiosk: { method: cash | card | comp | free | online, staff, kiosk }.
    door: row.metadata?.door ?? null,
    cancelledAt: row.cancelled_at ?? null,
    // The organizer's private note, kept on the metadata bag so it never
    // reaches the buyer's receipt.
    note:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.note ?? ""
        : "",
    // Raw persisted status (confirmed/refunded); the cockpit uses displayStatus.
    status: row.status ?? "confirmed",
    displayStatus: deriveOrderStatus(row),
    // Chosen offerings / purchasables + the booked slot (when any) live on the
    // order's metadata bag.
    offerings:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.offerings ?? null
        : null,
    purchasables:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.purchasables ?? null
        : null,
    slot:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.slot ?? null
        : null,
    discount:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.discount ?? null
        : null,
    // Add-on features (donation / early-bird savings / bundle contents / group
    // context) also ride on the order metadata bag.
    donation:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.donation ?? null
        : null,
    earlybird:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.earlybird ?? null
        : null,
    bundle:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.bundle ?? null
        : null,
    group:
      row.metadata && typeof row.metadata === "object"
        ? row.metadata.group ?? null
        : null,
    // Set when the order is one event of a season ticket: { id, name, percent, index, events }.
    season: row.metadata && typeof row.metadata === "object" ? row.metadata.season ?? null : null,
    stripeSessionId: row.stripe_session_id ?? null,
    stripePaymentIntentId: row.stripe_payment_intent_id ?? null,
    stripePaymentDetails:
      row.stripe_payment_details && typeof row.stripe_payment_details === "object"
        ? row.stripe_payment_details
        : null,
    createdAt: row.created_at,
  };
}
