
const DEFAULT_API_URL = "https://geiger.studio";

// `html` sends pre-rendered mail through the suite API (template is then just the log key).
// `from`, `replyTo` and `headers` (List-Unsubscribe and the like) are passed on for mail sent in an organiser's name.
export async function sendSuiteEmail({ template, to, data = {}, subject, html, from, replyTo, headers, idempotencyKey, signal } = {}) {
  const apiKey = process.env.GEIGER_EMAIL_API_KEY;
  const baseUrl = process.env.GEIGER_EMAIL_API_URL || DEFAULT_API_URL;

  if (!apiKey) {
    console.error("[email] GEIGER_EMAIL_API_KEY is not set — skipping send");
    return { ok: false, error: "not_configured" };
  }
  if (!template || !to) {
    return { ok: false, error: "template and to are required" };
  }

  try {
    const res = await fetch(`${baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({ template, to, data, subject, ...(html ? { html } : {}), ...(from ? { from } : {}), ...(replyTo ? { replyTo } : {}), ...(headers ? { headers } : {}) }),
      ...(signal ? { signal } : {}),
    });

    const json = await res.json().catch(() => ({}));

    if (!res.ok) {
      console.error("[email] send failed:", res.status, json?.error);
      return { ok: false, error: json?.error || `HTTP ${res.status}`, uncertain: res.status >= 500 };
    }

    return { ok: true, id: json.id, providerId: json.providerId };
  } catch (err) {
    console.error("[email] send request error:", err);
    return { ok: false, error: "request_failed", uncertain: true };
  }
}
