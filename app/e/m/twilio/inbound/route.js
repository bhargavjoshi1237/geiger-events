import { cleanPhone } from "@/lib/messaging/people";
import { inboundIntent } from "@/lib/messaging/twilio";
import { readTwilioCall } from "@/lib/messaging/twilio_hook";

// Replies to the project's number: STOP takes the person off the list, START puts them back.
export async function POST(request) {
  const call = await readTwilioCall(request, "/e/m/twilio/inbound");
  if (call instanceof Response) return call;
  const { sb, projectId, fields } = call;
  const channel = /^whatsapp:/i.test(fields.From || "") ? "whatsapp" : "sms";
  const address = cleanPhone(fields.From);
  const intent = inboundIntent(fields.Body);
  if (address && intent === "stop") {
    const { error } = await sb.from("message_optouts").upsert({ project_id: projectId, channel, address, reason: "stopped" }, { onConflict: "project_id,channel,address", ignoreDuplicates: true });
    if (error) return new Response("Try again", { status: 500 });
  } else if (address && intent === "start") {
    const { error } = await sb.from("message_optouts").delete().eq("project_id", projectId).eq("channel", channel).eq("address", address).eq("reason", "stopped");
    if (error) return new Response("Try again", { status: 500 });
  }
  return new Response("<Response></Response>", { headers: { "Content-Type": "text/xml" } });
}
