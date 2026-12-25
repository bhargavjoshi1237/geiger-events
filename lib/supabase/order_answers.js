// The organiser's answer to something a buyer asked for: kind is "group" or "transfer". Returns { ok, error, ... }.
export async function answerRequest(kind, id, approve) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/orders/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, approve }),
    });
    return await res.json();
  } catch (e) {
    console.error(`[orders.${kind}]`, e);
    return { ok: false };
  }
}
