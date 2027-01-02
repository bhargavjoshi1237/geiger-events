// Counts a visit to a public event page. No cookie and nothing in the browser's storage: the visit's id lives in this page's memory only.

let current = { event: "", id: null };

// Never throws, even when a blocker replaces fetch: the page and the checkout carry on without it.
const post = async (body) => {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/visits`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true, credentials: "omit" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
};

// People who ask not to be tracked aren't counted.
const optedOut = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";

export function startVisit(eventId) {
  if (typeof window === "undefined" || !eventId || current.event === eventId || optedOut()) return;
  const { search, hostname } = window.location;
  const id = post({ event: eventId, query: search.slice(0, 2000), referrer: document.referrer.slice(0, 500), host: hostname }).then((r) => r?.visit || null);
  current = { event: eventId, id };
}

// "checkout" when the visitor opens it, "payment" when they send their order. Does nothing on a page that didn't count a visit. Call it without waiting for it.
export async function visitStep(step, email = "") {
  const { event, id } = current;
  const visit = await id;
  if (visit) await post({ event, visit, step, ...(email ? { email } : {}) });
}
