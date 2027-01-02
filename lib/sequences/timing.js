// When each step of a drip sequence goes out. Pure.
// A step waits `delayDays` + `delayHours`. In a date sequence that is counted from the event's start instead, before or after it.

const HOUR = 3_600_000;
const whole = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));

export const stepDelay = (step) => whole(step?.delayDays, 730) * 24 * HOUR + whole(step?.delayHours, 23) * HOUR;

export const isDateBased = (config) => config?.trigger === "date";

// The instant a step of a date sequence belongs to.
export const stepMoment = (step, eventStart) => new Date(eventStart.getTime() + (step?.when === "after" ? 1 : -1) * stepDelay(step));

// The steps in the order they go out, each with its place in the list the organiser wrote.
export function orderSteps(config, eventStart = null) {
  const steps = (Array.isArray(config?.steps) ? config.steps : []).map((step, index) => ({ step, index }));
  if (!isDateBased(config)) return steps;
  const anchor = eventStart || new Date(0);
  return steps.map((s) => ({ ...s, at: stepMoment(s.step, anchor) })).sort((a, b) => a.at - b.at || a.index - b.index);
}

// Where someone who joins now starts: { index, at }, or null when nothing is left for them.
export function firstStep(config, { now = new Date(), eventStart = null } = {}) {
  const steps = orderSteps(config, eventStart);
  if (!steps.length) return null;
  if (!isDateBased(config)) return { index: 0, at: new Date(now.getTime() + stepDelay(steps[0].step)) };
  if (!eventStart) return null;
  // A step whose moment has passed is skipped, never sent late to someone who only just joined.
  const place = steps.findIndex((s) => s.at.getTime() > now.getTime());
  return place < 0 ? null : { index: place, at: steps[place].at };
}

// What to do with someone whose turn has come. `index` is their place in orderSteps().
//   { send: step, next: { index, at } | null } | { wait: Date } | { done: true }
export function stepNow(config, index, { now = new Date(), eventStart = null } = {}) {
  const steps = orderSteps(config, eventStart);
  const current = steps[index];
  if (!current) return { done: true };
  if (!isDateBased(config)) {
    const following = steps[index + 1];
    // The next wait starts when this one really went out, so a late run never bunches messages together.
    return { send: current.step, next: following ? { index: index + 1, at: new Date(now.getTime() + stepDelay(following.step)) } : null };
  }
  if (!eventStart) return { done: true };
  if (current.at > now) return { wait: current.at };
  const later = steps.findIndex((s, i) => i > index && s.at > now);
  const next = later < 0 ? null : { index: later, at: steps[later].at };
  // More than a day late, or a "before" message once the event is under way, makes no sense any more.
  const stale = now - current.at > 24 * HOUR || (current.step.when !== "after" && now >= eventStart);
  return stale ? { skip: true, next } : { send: current.step, next };
}
