// Records a door or kiosk sale through the server, which checks the staff code and sets the price.
export async function sellAtDoor(sale) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/door`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sale),
    });
    const data = await res.json().catch(() => null);
    return data || { ok: false, error: "Couldn't complete the sale." };
  } catch {
    return { ok: false, error: "No connection. The sale wasn't recorded." };
  }
}
