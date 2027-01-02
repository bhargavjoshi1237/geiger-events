// Undo and redo for the seat map editor. A step holds the sections it touched, with their chairs, as they were before and after.
// Each side is { sections, seats }; a section missing from one side didn't exist then.

const LIMIT = 50;

export const EMPTY_HISTORY = Object.freeze({ past: [], future: [] });

// The state of some sections, for one side of a step.
export function snapshot(ids, sections, seats) {
  const wanted = new Set(ids);
  return { sections: sections.filter((s) => wanted.has(s.id)), seats: seats.filter((s) => wanted.has(s.sectionId)) };
}

// Adds a finished step. Steps in a row with the same `merge` key (one chair clicked through its types) count as one.
export function remember(history, step) {
  const last = history.past.at(-1);
  if (step.merge && last?.merge === step.merge) {
    return { past: [...history.past.slice(0, -1), { ...last, after: step.after }], future: [] };
  }
  return { past: [...history.past, step].slice(-LIMIT), future: [] };
}

// What to write to take the latest step back, or to do it again: { step, from, to, remove }; null when there is none.
export function planStep(history, direction) {
  const step = direction === "undo" ? history.past.at(-1) : history.future.at(-1);
  if (!step) return null;
  const [from, to] = direction === "undo" ? [step.after, step.before] : [step.before, step.after];
  const stays = new Set(to.sections.map((s) => s.id));
  return { step, from, to, remove: from.sections.filter((s) => !stays.has(s.id)).map((s) => s.id) };
}

// Moves the step across once it's written. `paint` is the price level paint the write took away, for putting back the other way.
export function finishStep(history, direction, paint = []) {
  const [source, target] = direction === "undo" ? ["past", "future"] : ["future", "past"];
  const step = history[source].at(-1);
  if (!step) return history;
  // A merge key belongs to the edit still going on, so it ends here.
  const moved = { ...step, merge: null, paint: paint.length ? paint : step.paint };
  return { ...history, [source]: history[source].slice(0, -1), [target]: [...history[target], moved] };
}

// The map after a write: `ids` are replaced by what `to` holds, keeping the order sections are listed in.
export function applySide(ids, to, sections, seats) {
  const gone = new Set(ids);
  return {
    sections: [...sections.filter((s) => !gone.has(s.id)), ...to.sections].sort((a, b) => a.sortOrder - b.sortOrder),
    seats: [...seats.filter((s) => !gone.has(s.sectionId)), ...to.seats],
  };
}
