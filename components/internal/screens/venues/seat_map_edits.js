import { duplicateSections } from "../../../../lib/seating/duplicate.js";
import { generateSeats } from "../../../../lib/seating/generate.js";
import { EMPTY_HISTORY, applySide, finishStep, planStep, remember, snapshot } from "../../../../lib/seating/history.js";

// Every change the seat map editor makes, saved one at a time, with the ones still waiting laid over the saved map.

const NOTHING = { sections: [], seats: [] };
const idsOf = (list) => list.map((item) => item.id);

// Sections with their patches on. Chairs follow a move at once; for anything else they wait for the save, which works out their places.
export function patchView(view, patches) {
  const byId = new Map(patches.map((p) => [p.id, p.patch]));
  const shifts = new Map();
  const sections = view.sections.map((section) => {
    const patch = byId.get(section.id);
    if (!patch) return section;
    const next = { ...section, ...patch };
    if (patch.layout) next.layout = { ...section.layout, ...patch.layout };
    if (next.x !== section.x || next.y !== section.y) shifts.set(section.id, { dx: next.x - section.x, dy: next.y - section.y });
    return next;
  });
  if (!shifts.size) return { ...view, sections };
  const seats = view.seats.map((seat) => {
    const by = shifts.get(seat.sectionId);
    return by ? { ...seat, x: seat.x + by.dx, y: seat.y + by.dy } : seat;
  });
  return { ...view, sections, seats };
}

const patchSeats = (view, ids, patch) => ({ ...view, seats: view.seats.map((s) => (ids.has(s.id) ? { ...s, ...patch } : s)) });
const patchFloor = (view, partial) => ({ ...view, ...partial, config: { ...view.config, ...partial } });
const withSide = (view, ids, side) => ({ ...view, ...applySide(ids, side, view.sections, view.seats) });

// The names of the steps Undo and Redo will take once everything waiting has been saved; null when there is none.
export function nextSteps(history, waiting) {
  const past = history.past.map((step) => step.label);
  let future = history.future.map((step) => step.label);
  for (const change of waiting) {
    if (change.direction === "undo") future.push(...past.splice(-1));
    else if (change.direction === "redo") past.push(...future.splice(-1));
    else if (change.label) {
      past.push(change.label);
      future = [];
    }
  }
  return { undo: past.at(-1) ?? null, redo: future.at(-1) ?? null };
}

// `api` does the reading and writing; `say(why, about)` tells the person when a change was refused ("locked", "stale" or "failed").
export function createSeatMapEdits({ api, say }) {
  const listeners = new Set();
  // The latest photo of every section seen here, so bringing a section back never brings back a photo that was replaced.
  const photos = new Map();
  let lastId = 0;
  let queue = Promise.resolve();
  let state = { loaded: false, saved: null, waiting: [], preview: null, history: EMPTY_HISTORY, view: null, shown: null, steps: nextSteps(EMPTY_HISTORY, []) };

  // `view` is the saved map with the waiting changes on it; `shown` also has the drag or the typing going on right now.
  const set = (patch) => {
    const next = { ...state, ...patch };
    if (next.saved !== state.saved) {
      for (const s of next.saved?.sections ?? []) photos.set(s.id, { viewUrl: s.viewUrl, viewPath: s.viewPath });
    }
    if (next.saved !== state.saved || next.waiting !== state.waiting) {
      next.view = next.saved && next.waiting.reduce((view, change) => (change.show ? change.show(view) : view), next.saved);
    }
    if (next.view !== state.view || next.preview !== state.preview) {
      next.shown = next.view && next.preview ? patchView(next.view, next.preview) : next.view;
    }
    if (next.history !== state.history || next.waiting !== state.waiting) next.steps = nextSteps(next.history, next.waiting);
    state = next;
    listeners.forEach((listener) => listener());
  };

  const without = (...ids) => state.waiting.filter((change) => !ids.includes(change.id));
  const land = (ids, patch = {}) => {
    set({ ...patch, waiting: without(...[].concat(ids)) });
    return true;
  };

  // Takes a change back. A locked one wrote nothing; after anything else the map is read again.
  const refuse = async (ids, result, about) => {
    const why = result === "locked" || result === "stale" ? result : "failed";
    const fresh = why === "locked" ? null : await api.load();
    land(ids, { saved: fresh || state.saved, history: why === "stale" ? EMPTY_HISTORY : state.history });
    say(why, { ...about, reloaded: Boolean(fresh) });
    return false;
  };

  // A change with `show` is on the screen from now on; `run` saves it when its turn comes.
  const enqueue = (change, run, patch) => {
    lastId += 1;
    const id = lastId;
    set({ ...patch, waiting: [...state.waiting, { ...change, id }] });
    const job = queue
      .then(() => run(id))
      .catch((e) => {
        console.error("[seat_map_edits]", e);
        return refuse(id, false, { kind: "edit" });
      });
    queue = job.catch(() => {});
    return job;
  };

  // Writes one side of a step over the other. Returns { saved, paint }, or null when it was refused.
  const write = async (id, { from, to, paint }, about) => {
    const stays = new Set(idsOf(to.sections));
    const ids = [...new Set([...idsOf(from.sections), ...stays])];
    const side = { ...to, sections: to.sections.map((s) => ({ ...s, ...photos.get(s.id) })) };
    set({ waiting: state.waiting.map((change) => (change.id === id ? { ...change, show: (view) => withSide(view, ids, side) } : change)) });
    const touched = new Set(ids);
    const result = await api.putSections({
      ...side,
      remove: ids.filter((one) => !stays.has(one)),
      seen: state.saved.seats.filter((s) => touched.has(s.sectionId)),
      paint: paint ?? [],
    });
    if (result?.ok) return { saved: withSide(state.saved, ids, side), paint: result.paint };
    await refuse(id, result, about);
    return null;
  };

  // Writes whole sections: adding, copying or deleting them, or taking chairs off the map. `plan` works out { before, after } from the saved map when its turn comes.
  const replace = (change, plan) =>
    enqueue(change, async (id) => {
      const step = plan(state.saved);
      if (!step) return land(id);
      const done = await write(id, { from: step.before, to: step.after }, { kind: change.kind, count: step.before.sections.length });
      if (!done) return false;
      return land(id, { saved: done.saved, history: remember(state.history, { label: change.label, ...step, paint: done.paint }) });
    });

  const travel = (direction) =>
    enqueue({ direction }, async (id) => {
      const plan = planStep(state.history, direction);
      if (!plan) return land(id);
      if (plan.step.floor) {
        const saved = patchFloor(state.saved, plan.step.floor[direction === "undo" ? "before" : "after"]);
        if (!(await api.saveFloor(saved.config))) return refuse(id, false, { kind: direction, label: plan.step.label });
        return land(id, { saved, history: finishStep(state.history, direction) });
      }
      const done = await write(id, { from: plan.from, to: plan.to, paint: plan.step.paint }, { kind: direction, label: plan.step.label });
      if (!done) return false;
      return land(id, { saved: done.saved, history: finishStep(state.history, direction, done.paint) });
    });

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    load: () => enqueue({}, async (id) => land(id, { saved: (await api.load()) || null, loaded: true, history: EMPTY_HISTORY })),

    // Shows a drag or typing on the floor without saving it; null puts it back.
    preview(patches) {
      if (patches !== state.preview) set({ preview: patches });
    },

    // `patches` are [{ id, patch }], for one or more sections in one step.
    editSections(label, patches) {
      const run = async (id) => {
        const there = new Set(idsOf(state.saved.sections));
        const mine = patches.filter((p) => there.has(p.id));
        if (!mine.length) return land(id);
        const result = await api.saveSections(mine, state.saved.aspect);
        if (!result?.after) return refuse(id, result, { kind: "edit" });
        const { before, after, paint } = result;
        return land(id, { saved: withSide(state.saved, idsOf(mine), after), history: remember(state.history, { label, before, after, paint }) });
      };
      return enqueue({ label, show: (view) => patchView(view, patches) }, run, { preview: null });
    },

    // The same type or note on one or more chairs.
    editSeats(label, seatIds, patch) {
      const wanted = new Set(seatIds);
      return enqueue({ label, show: (view) => patchSeats(view, wanted, patch) }, async (id) => {
        const { saved } = state;
        const chairs = saved.seats.filter((s) => wanted.has(s.id));
        if (!chairs.length) return land(id);
        if (!(await api.updateSeats(idsOf(chairs), patch))) return refuse(id, false, { kind: "seats" });
        const after = patchSeats(saved, wanted, patch);
        const touched = new Set(chairs.map((s) => s.sectionId));
        const side = (view) => snapshot(touched, view.sections, view.seats);
        return land(id, { saved: after, history: remember(state.history, { label, before: side(saved), after: side(after) }) });
      });
    },

    // Takes chairs off the map, or puts them back. The place stays, so every other chair keeps its label and buyers see a gap.
    showSeats(label, seatIds, active) {
      const wanted = new Set(seatIds);
      const show = (view) => patchSeats(view, wanted, { active });
      return replace({ label, kind: active ? "restore" : "unseat", show }, (saved) => {
        const touched = new Set(saved.seats.filter((s) => wanted.has(s.id) && s.active !== active).map((s) => s.sectionId));
        if (!touched.size) return null;
        const after = show(saved);
        return { before: snapshot(touched, saved.sections, saved.seats), after: snapshot(touched, after.sections, after.seats) };
      });
    },

    // A new section with the chairs its layout asks for.
    add(section) {
      const label = `Add ${section.name}`;
      return replace({ label, kind: "add" }, (saved) => ({
        before: NOTHING,
        after: {
          sections: [section],
          seats: generateSeats(section, saved.aspect).map((seat) => ({
            ...seat,
            id: crypto.randomUUID(),
            seatMapId: section.seatMapId,
            sectionId: section.id,
            note: "",
            companionOf: null,
            active: true,
          })),
        },
      }));
    },

    // `onCopied` gets the ids of the copies as soon as they show.
    duplicate(label, ids, onCopied) {
      return replace({ label, kind: "duplicate" }, (saved) => {
        const picked = saved.sections.filter((s) => ids.includes(s.id));
        if (!picked.length) return null;
        const after = duplicateSections(picked, saved.seats, saved.sections);
        queueMicrotask(() => onCopied?.(idsOf(after.sections)));
        return { before: NOTHING, after };
      });
    },

    remove(label, ids) {
      const show = (view) => withSide(view, ids, NOTHING);
      return replace({ label, kind: "delete", show }, (saved) => {
        const before = snapshot(ids, saved.sections, saved.seats);
        return before.sections.length ? { before, after: NOTHING } : null;
      });
    },

    undo: () => travel("undo"),
    redo: () => travel("redo"),

    // Not a step to undo, since the old file goes. Resolves to { oldPath }, the file it took the place of, or false.
    setPhoto(sectionId, photo) {
      const patches = [{ id: sectionId, patch: photo }];
      return enqueue({ show: (view) => patchView(view, patches) }, async (id) => {
        const oldPath = state.saved.sections.find((s) => s.id === sectionId)?.viewPath || "";
        if (!(await api.updateSection(sectionId, photo))) return refuse(id, false, { kind: "photo" });
        land(id, { saved: patchView(state.saved, patches) });
        return { oldPath };
      });
    },

    // The floor's shape, centre feature and plan, and the places on it. Changes that pile up while one saves go together.
    // With a `label` it's a step to undo.
    editFloor(partial, label = null) {
      return enqueue({ label, floor: partial, show: (view) => patchFloor(view, partial) }, async () => {
        const end = state.waiting.findIndex((change) => !change.floor);
        const batch = end < 0 ? state.waiting : state.waiting.slice(0, end);
        if (!batch.length) return true;
        let [saved, history] = [state.saved, state.history];
        for (const change of batch) {
          const before = Object.fromEntries(Object.keys(change.floor).map((key) => [key, saved.config?.[key]]));
          if (change.label) history = remember(history, { label: change.label, before: NOTHING, after: NOTHING, floor: { before, after: change.floor } });
          saved = patchFloor(saved, change.floor);
        }
        if (!(await api.saveFloor(saved.config))) return refuse(idsOf(batch), false, { kind: "floor" });
        return land(idsOf(batch), { saved, history });
      });
    },

    // For work that remakes the map (a bowl, an import, a rebuild): it waits its turn, then the map is read again and the history starts over.
    remake(work) {
      return enqueue({}, async (id) => {
        const result = await work(state.saved);
        if (result === "locked") {
          land(id);
          return result;
        }
        const fresh = await api.load();
        land(id, { saved: fresh || state.saved, history: EMPTY_HISTORY });
        if (!fresh) say("failed", { kind: "reload" });
        return result;
      });
    },
  };
}
