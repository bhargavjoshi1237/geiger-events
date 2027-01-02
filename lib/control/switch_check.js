import { SENDING_OFF, SENDING_ON } from "../campaigns/sending.js";
import { questionProblems } from "../community/questions.js";
import { sequenceProblems } from "../sequences/check.js";
import { ApiError } from "../staff_access/errors.js";

// What the dashboard asks for before something goes live to guests, so the phone can't switch on half-written messages.
export function switchProblem(descriptor, before, after) {
  if (descriptor.module === "sequence") {
    const turnsOn = after.active && !(before?.active && before?.activated_at);
    return turnsOn ? sequenceProblems(after.config)[0] || (SENDING_ON ? "" : SENDING_OFF) : "";
  }
  if (descriptor.store !== "community" || before?.status === after.status) return "";
  if (["Live", "Open"].includes(after.status)) return questionProblems({ ...after, module: descriptor.module })[0] || "";
  if (descriptor.module !== "announcement" || !["Sent", "Scheduled"].includes(after.status)) return "";
  if (!String(after.config?.body || "").trim()) return "Write the message.";
  if (after.status === "Scheduled" && !(new Date(after.config?.scheduledFor || "") > new Date())) return "Pick a time to send it on the dashboard first.";
  return "";
}

export function checkSwitch(descriptor, before, patch) {
  const problem = switchProblem(descriptor, before, { ...before, ...patch });
  if (problem) throw new ApiError("invalid_state", 409, problem);
}
