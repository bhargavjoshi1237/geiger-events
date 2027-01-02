import { postJson } from "@/lib/messaging/post_json";

// Asks the server to email people already added to a workspace ("project") or an event's team ("event"), and sums up what happened.
export async function emailInvitations(kind, ids, message = "") {
  if (!ids.length) return { sent: [], failed: [], off: false, error: "" };
  const res = await postJson("/api/team/invitations", { kind, ids, message });
  const results = res.results || {};
  const having = (...outcomes) => ids.filter((id) => outcomes.includes(results[id]));
  return { sent: having("sent"), recent: having("recent"), failed: res.error ? ids : having("failed", "missing"), off: having("off").length > 0, error: res.error || "" };
}

// One sentence about people just added, true to what was sent.
export function invitationNews(count, { sent, failed, off }) {
  const people = count === 1 ? "They've" : `${count} people have`;
  if (off) return `${people} been added. Invitation emails are switched off in Settings, so ask them to sign in with that address.`;
  if (failed.length) return `${people} been added, but ${failed.length === count ? "the email" : `${failed.length} of the emails`} didn't send. Use Send Again.`;
  return sent.length === 1 ? "Invitation sent." : `${sent.length} invitations sent.`;
}
