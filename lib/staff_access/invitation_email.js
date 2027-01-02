import { EVENT_ROLE_SUMMARY } from "./event_team.js";
import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";

const p = (text) => paragraph(esc(text));
const quote = (message) => (message ? `<blockquote style="margin:0 0 14px;padding:0 0 0 12px;border-left:3px solid #e5e7eb">${p(message)}</blockquote>` : "");

// An invitation to a whole workspace, or to help run one event. Pure; the link opens the dashboard, where signing in with this address joins them.
export function teamInvitationEmail({ kind, workspace = "", eventName = "", role = "", name = "", from = "", email, message = "", url }) {
  const place = kind === "event" ? eventName || "an event" : workspace || "a workspace";
  const subject = kind === "event" ? `You're invited to help run ${place}` : `You're invited to ${place} on Geiger Events`;
  return {
    subject,
    html: emailShell({
      eyebrow: workspace || "Geiger Events",
      heading: subject,
      body:
        p(`Hi ${name || "there"},`) +
        p(`${from || "A teammate"} has invited you to ${kind === "event" ? `help run ${place}` : `join ${place}`}${role ? ` as ${role}` : ""}.`) +
        (kind === "event" && EVENT_ROLE_SUMMARY[role] ? p(EVENT_ROLE_SUMMARY[role]) : "") +
        quote(message) +
        p(`Sign in, or create an account, with ${email}. An invitation sent to one address can't be used by another.`),
      cta: { url, label: kind === "event" ? "Open the event" : "Open the workspace" },
      footer: "If you weren't expecting this, you can ignore it. Nothing happens until you sign in.",
    }),
  };
}
