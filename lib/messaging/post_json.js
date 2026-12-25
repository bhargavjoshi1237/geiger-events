// A dashboard call to one of the app's own routes: the answer, or { error } with a sentence to show.
export async function callJson(path, { method = "POST", body } = {}) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    return { error: json.error?.message || json.error || "Something went wrong. Please try again." };
  } catch {
    return { error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export const postJson = (path, body) => callJson(path, { body });

// The same for a guest page, whose routes sit beside the page itself.
export const postTo = postJson;
