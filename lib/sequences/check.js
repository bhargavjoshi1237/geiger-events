// What still stops a sequence from sending, in plain words. Shared by the editor and the server.

import { campaignProblems } from "../campaigns/check.js";
import { isDateBased } from "./timing.js";

export const SEQUENCE_TRIGGERS = [
  { value: "registration", label: "Someone registers or buys a ticket" },
  { value: "rsvp", label: "Someone's place is confirmed" },
  { value: "date", label: "The event's date" },
  { value: "manual", label: "You add people yourself" },
];

export const defaultSequenceConfig = () => ({ trigger: "registration", eventId: "", steps: [{ id: crypto.randomUUID(), channel: "email", delayDays: 0, delayHours: 0, subject: "", body: "", blocks: [], greeting: true }] });

export function sequenceProblems(config, { sender = null, texting = null } = {}) {
  const steps = Array.isArray(config?.steps) ? config.steps : [];
  const problems = [];
  if (!steps.length) problems.push("Add a step.");
  if (isDateBased(config) && !config.eventId) problems.push("Choose the event whose date this follows.");
  // Every trigger but a manual one comes with an event.
  const eventId = config?.eventId || (config?.trigger === "manual" ? null : "any");
  steps.forEach((step, i) => {
    for (const problem of campaignProblems({ channel: step.channel || "email", type: "sequence", content: step, eventId }, { sender, texting })) {
      problems.push(/Deliverability|settings\.$/.test(problem) ? problem : `Step ${i + 1}: ${problem}`);
    }
  });
  return [...new Set(problems)];
}
