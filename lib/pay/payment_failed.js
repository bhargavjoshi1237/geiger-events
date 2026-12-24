import { kickDispatch } from "@/lib/push/server/kick";
import { enqueueEmails } from "@/lib/push/server/store";
import { emitPaymentFailed } from "@/lib/workflows/emit";

// A delayed (bank) payment that fails leaves no order, so the buyer is told and can try again.
export async function tellPaymentFailed(session) {
  const email = session.metadata?.email || session.customer_details?.email || "";
  const eventId = session.metadata?.eventId || null;
  if (session.metadata?.kind || !eventId) return;
  await emitPaymentFailed(session);
  const queued = await enqueueEmails({
    eventId,
    type: "payment_failed",
    emails: [email],
    ref: { eventId, sessionId: session.id },
    dedupe: `payment_failed:${session.id}`,
  });
  if (queued) await kickDispatch();
}
