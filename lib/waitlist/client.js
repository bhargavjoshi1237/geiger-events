// The guest side of the waiting list API. Every call resolves to its answer, or { ok: false, error }.
const ENDPOINT = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/waitlist`;
const LOST = { ok: false, error: "We couldn't reach the server. Check your connection and try again." };

async function send(path, body) {
  try {
    const res = await fetch(`${ENDPOINT}${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    return (await res.json()) || LOST;
  } catch {
    return LOST;
  }
}

export const joinWaitlist = (guest) => send("", guest);
export const readPlace = async (token) => (token ? send(`/${encodeURIComponent(token)}`) : { ok: false, missing: true, error: "We couldn't find this place on the waitlist." });
export const changePlace = (token, action, options = {}) => send(`/${encodeURIComponent(token)}`, { action, ...options });
export const placePath = (eventId, token) => `/e/${eventId}/waitlist?t=${encodeURIComponent(token)}`;
