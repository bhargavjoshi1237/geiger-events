import { dispatchWebhooks, runWebhookHousekeeping } from "@/lib/api_webhooks/server/dispatch";

const BATCH = 25;

// Sends due webhook deliveries in batches while there's time. A failed one is retried on the schedule in lib/api_webhooks/catalog.js.
export async function dispatchDueWebhooks({ budgetMs = 35_000 } = {}) {
  // One batch can take up to a delivery timeout per row in flight, so the last one starts with room to finish.
  const until = Date.now() + Math.max(0, budgetMs - 15_000);
  const totals = { claimed: 0, succeeded: 0, failed: 0, dead: 0 };
  do {
    const batch = await dispatchWebhooks({ limit: BATCH });
    if (!batch.ok) return { ok: false, error: batch.error, ...totals };
    totals.claimed += batch.claimed;
    for (const result of batch.results) totals[result.outcome] = (totals[result.outcome] || 0) + 1;
    if (batch.claimed < BATCH) break;
  } while (Date.now() < until);
  return { ok: true, ...totals };
}

export async function trimWebhooks() {
  const housekeeping = await runWebhookHousekeeping();
  return housekeeping === null ? { ok: false, error: "Couldn't trim old deliveries." } : { ok: true, housekeeping };
}
