const TOKEN = /^[0-9a-f]{64}$/;

// Server-side read of the page behind a preview link: { event, version, published }, or null when the link doesn't work.
export async function fetchSharedEvent(token) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !TOKEN.test(String(token || ""))) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/shared_event_page`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "events" },
      body: JSON.stringify({ p_token: token }),
      cache: "no-store",
    });
    const found = res.ok ? await res.json() : null;
    return found?.event?.id ? found : null;
  } catch (error) {
    console.error("[e/shared] read failed", error);
    return null;
  }
}
