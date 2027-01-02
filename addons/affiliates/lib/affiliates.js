"use client";

import { balanceOf } from "@/lib/conference/affiliate_money";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/events";
import { selectAll } from "@/lib/supabase/select_all";
import { getUser } from "@/lib/supabase/user";

const TABLE = "affiliates";

export function normalizeAffiliate(row) {
  if (!row) return null;
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    portalMemberId: row.portal_member_id ?? null,
    name: row.name ?? "",
    email: row.email ?? "",
    slug: row.slug ?? "",
    status: row.status ?? "invited",
    invitedAt: row.invited_at ?? null,
    acceptedAt: row.accepted_at ?? null,
    payoutDetails:
      row.payout_details && typeof row.payout_details === "object"
        ? row.payout_details
        : {},
    notes: row.notes ?? "",
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? null,
    ...meta,
  };
}

function toRow(input) {
  const row = {};
  const map = {
    projectId: "project_id",
    portalMemberId: "portal_member_id",
    name: "name",
    email: "email",
    slug: "slug",
    status: "status",
    notes: "notes",
    payoutDetails: "payout_details",
    metadata: "metadata",
  };
  for (const [key, col] of Object.entries(map)) {
    if (key in input) row[col] = input[key];
  }
  if ("invitedAt" in input) row.invited_at = input.invitedAt || null;
  if ("acceptedAt" in input) row.accepted_at = input.acceptedAt || null;
  if ("email" in input) row.email = String(input.email || "").trim().toLowerCase();
  return row;
}

export async function listAffiliates(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() => sb.from(TABLE).select("*").eq("project_id", projectId).is("deleted_at", null).order("created_at", { ascending: false }).order("id"));
    if (error) {
      console.error("[affiliates.list]", error.message);
      return null;
    }
    return (data || []).map(normalizeAffiliate);
  } catch (e) {
    console.error("[affiliates.list]", e);
    return null;
  }
}

export async function getAffiliate(id) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("id", id)
      .is("deleted_at", null)
      .single();
    if (error) {
      console.error("[affiliates.get]", error.message);
      return null;
    }
    return normalizeAffiliate(data);
  } catch (e) {
    console.error("[affiliates.get]", e);
    return null;
  }
}

export async function createAffiliate(projectId, input) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const user = await getUser();
    const payload = {
      ...toRow({ ...input, projectId }),
      status: input.status || "invited",
      invited_at: input.invitedAt || new Date().toISOString(),
      created_by: user?.id ?? null,
    };
    if (input.id) payload.id = input.id; // honour the optimistic UUID
    const { data, error } = await sb
      .from(TABLE)
      .insert(payload)
      .select("*")
      .single();
    if (error) {
      console.error("[affiliates.create]", error.message);
      return null;
    }
    return normalizeAffiliate(data);
  } catch (e) {
    console.error("[affiliates.create]", e);
    return null;
  }
}

export async function updateAffiliate(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .update(toRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[affiliates.update]", error.message);
      return null;
    }
    return normalizeAffiliate(data);
  } catch (e) {
    console.error("[affiliates.update]", e);
    return null;
  }
}

export async function softDeleteAffiliate(id) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { error } = await sb
      .from(TABLE)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      console.error("[affiliates.delete]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[affiliates.delete]", e);
    return false;
  }
}

async function figures(name, args) {
  if (!args.p_project || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc(name, args);
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.error(`[affiliates.${name}]`, e?.message || e);
    return null;
  }
}

// What each affiliate has earned, is owed and was paid, one row per currency.
export const listBalances = (projectId) => figures("affiliate_balances", { p_project: projectId }).then((rows) => rows && rows.map(balanceOf));

// Visits, orders and commission per tracked link: { [enrolmentId]: { clicks, orders, earned: [{ currency, amount }] } }.
export async function listLinkFigures(projectId, programId) {
  const rows = await figures("affiliate_link_figures", { p_project: projectId, p_program: programId });
  if (!rows) return null;
  const out = {};
  for (const r of rows) {
    const mine = (out[r.enrolment_id] ||= { clicks: Number(r.clicks) || 0, orders: 0, earned: [] });
    mine.orders += Number(r.orders) || 0;
    if (r.currency) mine.earned.push({ currency: r.currency, amount: Number(r.earned) || 0 });
  }
  return out;
}
