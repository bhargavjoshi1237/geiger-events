import { valuesFor } from "./context.js";
import { messageUrls } from "./links.js";
import { fillTags, hasContent, renderEmail, renderPush, renderText, toBlocks } from "./render.js";
import { isTooLate, variantContent } from "./rules.js";

const NOTES = {
  sequence: "You're getting this because of your booking or registration.",
  workflow: "You're getting this because of your booking or registration.",
  announcement: "You're getting this because you're part of this organizer's events.",
  follow: "You're getting this because you follow this organizer.",
  webinar: "You're getting this because you registered for this webinar.",
};

// Every invite asks for an answer, and every reminder stops once its event is under way.
function withReply(content, type) {
  const blocks = toBlocks(content);
  return type === "invite" && !blocks.some((b) => b.type === "rsvp") ? { ...content, blocks: [...blocks, { id: "rsvp", type: "rsvp" }] } : { ...content, blocks };
}

// The finished message for one row: { skip } or what its channel needs.
export function composeMessage(row, context, { baseUrl, now = new Date() }) {
  if (isTooLate(row, now)) return { skip: "too_late" };
  const campaign = row.source === "campaign" ? context.campaigns.get(row.source_id) : null;
  if (row.source === "campaign" && !campaign) return { skip: "cancelled" };
  // The place was given back or taken away, or the webinar is off.
  if (row.source === "webinar" && context.webinars?.get(row.id) !== "") return { skip: context.webinars?.get(row.id) || "removed" };
  const content = campaign ? variantContent(campaign.content, campaign.ab, row.variant) : row.content || {};
  const type = campaign?.type || content.type || "";
  const { event, sender, tags, values } = valuesFor(row, context, { baseUrl });
  if (event?.deleted_at || (event?.status === "Cancelled" && ["invite", "reminder"].includes(type))) return { skip: "event_cancelled" };

  // Taken back before the email went out.
  if (row.source === "follow" && (!event || ["Draft", "Cancelled"].includes(event.status) || event.visibility !== "Public")) return { skip: "event_cancelled" };

  const urls = messageUrls(baseUrl, row.id, { track: sender.track });
  if (row.channel === "push") {
    const push = renderPush({ content, values });
    return push.title || push.body ? { push: { title: push.title || sender.name || "Update", body: push.body } } : { skip: "empty" };
  }
  if (row.channel === "sms" || row.channel === "whatsapp") {
    const replies = { reply: () => urls.reply() };
    if (row.channel === "whatsapp" && content.template?.sid) {
      const named = { ...values, rsvp_link: urls.reply() };
      const variables = Object.fromEntries(Object.entries(content.template.variables || {}).map(([k, v]) => [k, fillTags(v, named)]));
      return { text: { template: { sid: content.template.sid, variables } } };
    }
    const body = renderText({ content, values, urls: replies, rsvp: type === "invite", optOutLine: row.channel === "sms" ? "Reply STOP to opt out." : "" });
    return String(content.body || "").trim() ? { text: { body } } : { skip: "empty" };
  }

  if (!hasContent(content)) return { skip: "empty" };
  const withSignOff = sender.signOff && content.greeting ? { ...content, blocks: [...toBlocks(content), { id: "sign", type: "text", text: sender.signOff }] } : content;
  const mail = renderEmail({
    content: withReply(withSignOff, type),
    values, tags, event, urls,
    organizer: sender.name,
    settings: sender,
    greeting: content.greeting ? sender.greeting : "",
    footerNote: NOTES[row.source] || (campaign?.audience?.source === "event" ? "You're getting this because you registered for this event."
      : campaign?.audience?.source === "followers" ? NOTES.follow : "You're getting this because you're on this organizer's contact list."),
  });
  return { email: { ...mail, subject: mail.subject || event?.name || sender.name || "News", urls, sender } };
}
