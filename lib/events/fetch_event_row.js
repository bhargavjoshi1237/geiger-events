// Server-side read of an event's public details for the ISR public routes (/e/[id] and its sub-pages).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchEventRow(id, { revalidate = 10 } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !UUID.test(String(id || ""))) return null;
  try {
    const res = await fetch(
      `${url}/rest/v1/rpc/public_event?p_event_id=${encodeURIComponent(id)}`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Accept-Profile": "events",
        },
        next: { revalidate },
      },
    );
    if (!res.ok) return null;
    const row = await res.json();
    return row?.id ? row : null;
  } catch (err) {
    console.error("[e/:id] server read failed", err);
    return null;
  }
}
