"use client";

import { orderLines } from "@/lib/orders/lines";
import { callJson } from "@/lib/messaging/post_json";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/events";
import { selectAll } from "@/lib/supabase/select_all";

const COMMISSIONS = "affiliate_commissions";
const PAYOUTS = "affiliate_payouts";

export function normalizeCommission(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    programId: row.program_id ?? null,
    enrolmentId: row.enrolment_id ?? null,
    affiliateId: row.affiliate_id ?? null,
    orderId: row.order_id ?? null,
    payoutId: row.payout_id ?? null,
    source: row.source ?? "link",
    baseAmount: Number(row.base_amount ?? 0),
    rateModel: row.rate_model ?? "percent",
    rateValue: Number(row.rate_value ?? 0),
    amount: Number(row.amount ?? 0),
    grossAmount: Number(row.gross_amount ?? row.amount ?? 0),
    owedBack: Number(row.owed_back ?? 0),
    currency: row.currency || "usd",
    state: row.state ?? "pending",
    approvedAt: row.approved_at ?? null,
    reversedAt: row.reversed_at ?? null,
    reversalReason: row.reversal_reason ?? "",
    createdAt: row.created_at ?? null,
    eventName: row.program?.event?.name || "",
    affiliate: row.affiliates
      ? { id: row.affiliates.id, name: row.affiliates.name, email: row.affiliates.email }
      : null,
    order: row.event_orders
      ? {
          id: row.event_orders.id,
          buyerName: row.event_orders.buyer_name ?? "",
          buyerEmail: row.event_orders.buyer_email ?? "",
          ticketName: row.event_orders.ticket_name ?? "",
          quantity: Number(row.event_orders.quantity ?? 0),
          lines: orderLines({ ...row.event_orders, metadata: { lines: row.event_orders.lines } }),
          total: Number(row.event_orders.total ?? 0),
        }
      : null,
  };
}

const SELECT = "*, affiliates(id, name, email), event_orders(id, buyer_name, buyer_email, ticket_name, quantity, total, lines:metadata->lines), program:affiliate_programs(event:events(name))";

export async function listCommissions(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() => sb.from(COMMISSIONS).select(SELECT).eq("project_id", projectId).order("created_at", { ascending: false }).order("id"));
    if (error) throw error;
    return (data || []).map(normalizeCommission);
  } catch (e) {
    console.error("[affiliates.commissions.list]", e?.message || e);
    return null;
  }
}

const call = (projectId, body) => callJson("/api/conference/affiliates", { body: { projectId, ...body } });

// "approve", "reverse" or "restore" for a set of commissions. Resolves to { changed } or { error }.
export async function reviewCommissions(projectId, ids, action) {
  let changed = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const res = await call(projectId, { action, ids: ids.slice(i, i + 500) });
    if (res.error) return res;
    changed += res.changed;
  }
  return { changed };
}

export const refreshTiers = (projectId, programId) => call(projectId, { action: "tiers", programId });

export function normalizePayout(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    affiliateId: row.affiliate_id ?? null,
    periodStart: row.period_start ?? null,
    periodEnd: row.period_end ?? null,
    amount: Number(row.amount ?? 0),
    currency: row.currency || "usd",
    method: row.method ?? "manual",
    reference: row.reference ?? "",
    state: row.state ?? "draft",
    sentAt: row.sent_at ?? null,
    notes: row.notes ?? "",
    createdAt: row.created_at ?? null,
    affiliate: row.affiliates
      ? { id: row.affiliates.id, name: row.affiliates.name, email: row.affiliates.email, payTo: row.affiliates.payout_details?.text || "" }
      : null,
  };
}

export async function listPayouts(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() => sb.from(PAYOUTS).select("*, affiliates(id, name, email, payout_details)").eq("project_id", projectId).is("deleted_at", null).order("created_at", { ascending: false }).order("id"));
    if (error) throw error;
    return (data || []).map(normalizePayout);
  } catch (e) {
    console.error("[affiliates.payouts.list]", e?.message || e);
    return null;
  }
}

// Collects one affiliate's approved commission in one currency into a draft.
export const createPayout = (projectId, { affiliateId, currency, method, reference }) => call(projectId, { action: "payout", affiliateId, currency, method, reference });

// "sent", "failed" or "removed".
export const setPayout = (projectId, id, action, email = true) => call(projectId, { action, id, email });
export const savePayoutDetails = (projectId, id, { method, reference }) => call(projectId, { action: "details", id, method, reference });
