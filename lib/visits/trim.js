import { adminClient } from "@/lib/supabase/admin";

// Daily: drops old visits, yesterday's secret and the codes that tied an order to its visit.
export async function trimVisits() {
  const { data, error } = await adminClient().rpc("trim_page_visits", { p_limit: 20_000 });
  return error ? { ok: false, error: error.message } : { ok: true, removed: data ?? 0 };
}
