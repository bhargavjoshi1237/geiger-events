const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Server-side read of a series that has its public page switched on, with its coming public events. `{ failed }` when it couldn't be read.
export async function fetchSeries(id, { revalidate = 10 } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { failed: true };
  if (!UUID.test(String(id || ""))) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/public_series?p_series_id=${encodeURIComponent(id)}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Accept-Profile": "events" },
      next: { revalidate },
    });
    if (!res.ok) throw new Error(`read ${res.status}`);
    const series = await res.json();
    return series?.id ? series : null;
  } catch (error) {
    console.error("[e.series]", error);
    return { failed: true };
  }
}
