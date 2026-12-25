import { normalizeSpec } from "../audience/resolve.js";

const FROM_CHANNEL = { Email: ["email"], SMS: ["sms"] };

// An announcement always shows in the guest portal and goes to phones with notifications on. This is what it goes out by as well.
// The phone app only knows the single `channel`; when that was changed there, it wins.
export function channelsOf(config) {
  const picked = FROM_CHANNEL[config?.channel] || [];
  const list = Array.isArray(config?.channels) ? config.channels.filter((c) => ["email", "sms"].includes(c)) : null;
  return list && (picked.length ? list.includes(picked[0]) : !list.length) ? list : picked;
}

export const withChannels = (config, channels) => ({ ...config, channels, channel: channels.includes("email") ? "Email" : channels.includes("sms") ? "SMS" : "In-app" });

export function isEveryone(audience) {
  const spec = normalizeSpec(audience);
  return spec.mode === "all" && spec.scope === "project" && !(spec.exclude || []).length;
}
