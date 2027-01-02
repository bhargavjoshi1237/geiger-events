import { statusEvent } from "@/lib/messaging/twilio";
import { readTwilioCall } from "@/lib/messaging/twilio_hook";

// Twilio's delivery reports for texts and WhatsApp.
export async function POST(request) {
  const call = await readTwilioCall(request, "/e/m/twilio/status");
  if (call instanceof Response) return call;
  const event = statusEvent(call.fields);
  if (event) {
    const { error } = await call.sb.rpc("message_event", { p_provider_id: call.fields.MessageSid, p_type: event.type, p_reason: event.reason || null });
    // Twilio tries again when it isn't told the report arrived.
    if (error) return new Response("Try again", { status: 500 });
  }
  return new Response(null, { status: 204 });
}
