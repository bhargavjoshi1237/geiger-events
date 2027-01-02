"use client";

import { fromMinorUnits } from "@geiger/pay";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";

// Reads of events.order_installments, the payments of a payment plan. Only the server writes them.

const COLUMNS = "id, order_id, event_id, seq, amount, late_fee, refunded, currency, due_at, status, attempts, next_attempt_at, paid_at, last_error";

const normalize = (row) => ({
  id: row.id,
  orderId: row.order_id,
  eventId: row.event_id,
  seq: row.seq,
  currency: row.currency,
  amount: fromMinorUnits(Number(row.amount), row.currency),
  lateFee: fromMinorUnits(Number(row.late_fee || 0), row.currency),
  refunded: fromMinorUnits(Number(row.refunded || 0), row.currency),
  dueAt: row.due_at,
  status: row.status,
  attempts: Number(row.attempts) || 0,
  nextAttemptAt: row.next_attempt_at,
  paidAt: row.paid_at,
  lastError: row.last_error || "",
});

async function list(column, value) {
  if (!value || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() => sb.from("order_installments").select(COLUMNS).eq(column, value).order("due_at").order("id"));
    if (error) {
      console.error("[installments.list]", error.message);
      return null;
    }
    return data.map(normalize);
  } catch (e) {
    console.error("[installments.list]", e);
    return null;
  }
}

export const listOrderInstallments = (orderId) => list("order_id", orderId);
export const listProjectInstallments = (projectId) => list("project_id", projectId);
