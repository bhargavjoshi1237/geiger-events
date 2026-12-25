import { adminClient } from "@/lib/supabase/admin";
import { seatsForOrders } from "@/lib/supabase/order_seats";
import { withOrderSeats } from "@/lib/seating/seat_fields";
import { payerOf } from "@/lib/orders/buyer_terms";
import { orderLines } from "@/lib/orders/lines";
import { emailPattern } from "@/lib/portal/email_pattern";
import { includedSummary } from "@/lib/memberships/entitlements";
import { projectCurrency } from "@/lib/pay/server";

function orderCode(id) {
  return id ? `GE-${String(id).replace(/-/g, "").slice(0, 8).toUpperCase()}` : "";
}

const EVENT_SELECT =
  "name, event_date, event_time, venue, address, city, timezone, cover_url, project_id, currency:metadata->payments->>currency, liveCodes:metadata->checkin->liveCodes";

function mapOrder(o) {
  const meta = o.metadata && typeof o.metadata === "object" ? o.metadata : {};
  const offerings = Array.isArray(meta.offerings) ? meta.offerings : [];
  const purchasables = Array.isArray(meta.purchasables) ? meta.purchasables : [];
  const slot = meta.slot && typeof meta.slot === "object" ? meta.slot : null;
  const discount = meta.discount && typeof meta.discount === "object" ? meta.discount : null;
  const donation = meta.donation && typeof meta.donation === "object" ? meta.donation : null;
  const bundle = meta.bundle && typeof meta.bundle === "object" ? meta.bundle : null;
  const group = meta.group && typeof meta.group === "object" ? meta.group : null;
  const earlybird = meta.earlybird && typeof meta.earlybird === "object" ? meta.earlybird : null;
  const tax = meta.tax && typeof meta.tax === "object" && Number(meta.tax.amount) > 0 ? { amount: Number(meta.tax.amount), inclusive: Boolean(meta.tax.inclusive) } : null;
  return {
    id: o.id,
    orderCode: orderCode(o.id),
    eventId: o.event_id,
    projectId: o.event?.project_id ?? null,
    eventName: o.event?.name ?? "Event",
    eventDate: o.event?.event_date ?? "",
    eventTime: o.event?.event_time ?? "",
    venue: o.event?.venue ?? "",
    address: o.event?.address ?? "",
    city: o.event?.city ?? "",
    timezone: o.event?.timezone ?? "",
    organizer: o.event?.organizer ?? "",
    // The ticket's code refreshes by itself, so it only shows in the account.
    liveCode: o.event?.liveCodes === true,
    coverUrl: o.event?.cover_url ?? "",
    buyerName: o.buyer_name ?? "",
    buyerEmail: o.buyer_email ?? "",
    ticket: o.ticket_name ?? "",
    quantity: o.quantity ?? 1,
    unitPrice: Number(o.ticket_price ?? 0),
    // Ticket by ticket; an order that mixes them has several, and then unitPrice is only their average.
    lines: orderLines(o),
    total: Number(o.total ?? 0),
    // The currency it was sold in; the event's may have changed since.
    currency: meta.currency || o.event?.currency || "usd",
    tax,
    payInParts: Boolean(meta.plan),
    // A transferred order was paid for by an earlier holder.
    receivedFrom: meta.transferredFrom ? meta.transferredFrom.name || meta.transferredFrom.email || "" : "",
    paidFor: payerOf(o).toLowerCase() !== String(o.buyer_email || "").toLowerCase(),
    offerings,
    purchasables,
    slot,
    discount,
    donation,
    bundle,
    group,
    earlybird,
    paid: Boolean(o.stripe_payment_intent_id),
    status: o.status ?? "confirmed",
    createdAt: o.created_at,
  };
}

const ORDER_SELECT =
  "id, event_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, status, metadata, stripe_payment_intent_id, created_at, event:events(" +
  EVENT_SELECT +
  ", organizer)";

// Rows as portal orders, each with its seats, read once for the whole list.
async function mapOrders(sb, rows) {
  const orders = rows.map(mapOrder);
  return withOrderSeats(orders, await seatsForOrders(orders.map((o) => o.id), { client: sb }));
}

export async function listMemberOrders(email) {
  const sb = adminClient();
  if (!sb || !email) return [];
  const { data, error } = await sb
    .from("event_orders")
    .select(ORDER_SELECT)
    .ilike("buyer_email", emailPattern(email))
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[portal.orders]", error.message);
    return null;
  }
  return mapOrders(sb, data || []);
}

export async function getMemberOrder(email, orderId) {
  const sb = adminClient();
  if (!sb || !email || !orderId) return null;
  const { data, error } = await sb
    .from("event_orders")
    .select(ORDER_SELECT)
    .eq("id", orderId)
    .ilike("buyer_email", emailPattern(email))
    .maybeSingle();
  if (error) {
    console.error("[portal.order]", error.message);
    return null;
  }
  return data ? (await mapOrders(sb, [data]))[0] : null;
}

// No email/session check — the order id itself is the bearer secret, same as
// the "Order ID" QR encoding option. Used only by the public ticket-QR image
// route so an emailed ticket renders without the recipient being signed in.
export async function getOrderPublic(orderId) {
  const sb = adminClient();
  if (!sb || !orderId) return null;
  const { data, error } = await sb
    .from("event_orders")
    .select(ORDER_SELECT)
    .eq("id", orderId)
    .maybeSingle();
  if (error) {
    console.error("[portal.orderPublic]", error.message);
    return null;
  }
  return data ? (await mapOrders(sb, [data]))[0] : null;
}

export async function listMemberEntitlements(orders) {
  const sb = adminClient();
  const rows = Array.isArray(orders) ? orders : [];
  if (!sb || !rows.length) return {};

  const entries = await Promise.all(
    rows.map(async (order) => {
      const { data, error } = await sb.rpc("issue_entitlements_for_order", {
        p_order: order.id,
      });
      if (error) {
        console.error("[portal.entitlements]", error.message);
        return [order.id, []];
      }
      return [
        order.id,
        (data || []).map((e) => ({
          allocationId: e.allocation_id,
          itemId: e.item_id,
          name: e.variant_label ? `${e.item_name} — ${e.variant_label}` : e.item_name,
          imageUrl: e.image_url ?? "",
          issuance: e.issuance ?? "",
          periodMode: e.period_mode ?? "none",
          periodLabel: e.period_label ?? "",
          entitled: Number(e.entitled_qty ?? 0),
          collected: Number(e.redeemed_qty ?? 0),
          remaining: Number(e.remaining ?? 0),
          lastAt: e.last_at ?? null,
          blockedReason: e.blocked_reason ?? "",
        })),
      ];
    }),
  );

  return Object.fromEntries(entries.filter(([, list]) => list.length));
}

export async function listMemberMemberships(email) {
  const sb = adminClient();
  if (!sb || !email) return [];
  const { data, error } = await sb
    .from("membership_members")
    .select(
      "id, project_id, status, started_at, expires_at, metadata, plan:ticketing_records(name, config)",
    )
    .ilike("email", emailPattern(email))
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[portal.memberships]", error.message);
    return null;
  }
  const currencies = new Map(await Promise.all([...new Set((data || []).map((m) => m.project_id))].map(async (id) => [id, await projectCurrency(id).catch(() => "usd")])));
  return (data || []).map((m) => {
    const cfg = m.plan?.config && typeof m.plan.config === "object" ? m.plan.config : {};
    return {
      id: m.id,
      planName: m.plan?.name ?? "Membership",
      description: cfg.description ?? "",
      benefits: Array.isArray(cfg.benefits) ? cfg.benefits : [],
      included: includedSummary(cfg),
      // What this member pays, which a later price change doesn't touch.
      price: Number(m.metadata?.price ?? cfg.price ?? 0),
      currency: m.metadata?.currency || currencies.get(m.project_id),
      billingPeriod: m.metadata?.billingPeriod ?? cfg.billingPeriod ?? "",
      autoRenew: m.metadata?.autoRenew === true,
      discountPercent: Number(cfg.discountPercent ?? 0),
      posterUrl: cfg.posterUrl ?? "",
      status: m.status ?? "Active",
      startedAt: m.started_at ?? null,
      expiresAt: m.expires_at ?? null,
    };
  });
}

export function ticketsFromOrders(orders) {
  return (orders || [])
    .filter((o) => o.status !== "cancelled" && o.status !== "refunded")
    .map((o) => ({
      id: o.id,
      orderCode: o.orderCode,
      eventId: o.eventId,
      eventName: o.eventName,
      eventDate: o.eventDate,
      eventTime: o.eventTime,
      venue: o.venue,
      address: o.address,
      city: o.city,
      timezone: o.timezone,
      organizer: o.organizer,
      liveCode: o.liveCode,
      coverUrl: o.coverUrl,
      buyerName: o.buyerName,
      buyerEmail: o.buyerEmail,
      ticket: o.ticket,
      seats: o.seats,
      seatLabel: o.seatLabel,
      quantity: o.quantity,
      unitPrice: o.unitPrice,
      lines: o.lines,
      total: o.total,
      currency: o.currency,
      offerings: o.offerings,
      purchasables: o.purchasables,
      slot: o.slot,
      discount: o.discount,
      donation: o.donation,
      bundle: o.bundle,
      group: o.group,
      earlybird: o.earlybird,
      tax: o.tax,
      payInParts: o.payInParts,
      receivedFrom: o.receivedFrom,
      paidFor: o.paidFor,
      paid: o.paid,
      status: o.status,
      refund: o.refund || null,
      createdAt: o.createdAt,
    }));
}
