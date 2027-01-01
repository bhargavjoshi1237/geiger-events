import { createRunner } from "./runner.js";

// Every chat about one event that is open on this page. Each has its own runner, so one can work while the person reads another.

const ELSEWHERE = "They are looking at another chat right now, so nothing opened. Tell them what to look at in words.";

export function createChats({ api, eventId, hooks = {}, newId, makeRunner = createRunner }) {
  const listeners = new Set();
  const runners = new Map();
  let count = 0;
  // `keepsChats` is whether there is a list to go back to, and `saved` is that list: null until it's read. `open` says what each open chat is doing, by its saved id.
  let state = { shown: null, runner: null, saved: null, failed: false, open: {}, keepsChats: false };

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const each = (fn) => [...runners.values()].forEach(fn);

  // Text arrives many times a second, so the list only hears about what it shows.
  function look() {
    const open = {};
    each((runner) => {
      const { sessionId, working, question, problem, title, turns, phase, keepsChats } = runner.getState();
      if (keepsChats && !state.keepsChats) set({ keepsChats });
      if (sessionId) open[sessionId] = { title, status: question || problem ? "waiting" : working ? "working" : "", used: turns.length > 0, ready: phase === "ready" };
    });
    if (JSON.stringify(open) !== JSON.stringify(state.open)) set({ open });
  }

  function hooksFor(key) {
    const here = () => state.shown === key;
    return {
      mark: () => hooks.mark?.(),
      seeing: () => (here() ? hooks.seeing?.() : undefined),
      onRow: (row, mark) => {
        for (const [other, runner] of runners) if (other !== key && runner.getState().turns.length) runner.note("The event was changed in another chat.");
        return hooks.onRow?.(row, mark);
      },
      onVersion: () => hooks.onVersion?.(),
      usualEffort: () => hooks.usualEffort?.(),
      onEffort: (level) => hooks.onEffort?.(level),
      lookAtPage: (input) => (here() ? hooks.lookAtPage(input) : { content: ELSEWHERE, is_error: true }),
      takePictures: (input) => (here() ? hooks.takePictures(input) : { content: ELSEWHERE, is_error: true }),
      storePicture: (file, place) => hooks.storePicture(file, place),
      dropPicture: (link) => hooks.dropPicture?.(link),
      openScreen: (section) => (here() ? hooks.openScreen(section) : { content: ELSEWHERE, is_error: true }),
      showSection: (section) => (here() ? hooks.showSection(section) : { content: ELSEWHERE }),
    };
  }

  function drop(key) {
    const left = runners.get(key)?.close() || [];
    runners.delete(key);
    return left;
  }

  // An unused chat is put away when the person moves on from it. What it was meant to start with goes back into the message box.
  function show(key) {
    const last = state.shown;
    const before = last === key ? null : runners.get(last)?.getState();
    if (before && before.phase !== "opening" && !before.turns.length && !before.working) {
      const left = drop(last);
      if (left.length) hooks.onUnsent?.(left);
    }
    set({ shown: key, runner: runners.get(key) });
    look();
  }

  function add(options) {
    const key = `chat-${(count += 1)}`;
    const runner = makeRunner({ api, eventId, hooks: hooksFor(key), ...(newId ? { newId } : {}) });
    runners.set(key, runner);
    runner.subscribe(look);
    show(key);
    return runner.open(options);
  }

  const opened = (sessionId) => [...runners].find(([, runner]) => runner.getState().sessionId === sessionId);

  function select(sessionId) {
    const found = opened(sessionId);
    return found ? show(found[0]) : add({ sessionId });
  }

  // `items` are messages the new chat starts with.
  function start({ modelId, items = [] } = {}) {
    const now = state.runner?.getState();
    if (!modelId && !items.length && now?.phase === "ready" && !now.turns.length && !now.working) return undefined;
    return add({ resume: false, modelId, items });
  }

  async function load() {
    try {
      const { chats } = await api.chats(eventId);
      set({ saved: chats, failed: false });
    } catch {
      set({ failed: true });
    }
  }

  const manage = (sessionId, action, more) => api.manage({ eventId, sessionId, action, ...more });
  const patch = (sessionId, change) => state.saved && set({ saved: state.saved.map((chat) => (chat.id === sessionId ? { ...chat, ...change } : chat)) });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    use(next) {
      hooks = next;
    },
    begin: (options) => add(options),
    select,
    start,
    load,
    note: (text) => each((runner) => runner.note(text)),
    working: () => [...runners.values()].some((runner) => runner.getState().working),
    async rename(sessionId, title) {
      await manage(sessionId, "rename", { title });
      opened(sessionId)?.[1].rename(title);
      patch(sessionId, { title });
    },
    async pin(sessionId, pinned) {
      await manage(sessionId, "pin", { pinned });
      patch(sessionId, { pinned });
    },
    // Copies a chat up to one of its replies, or all of it, and opens the copy.
    async copy(sessionId, { title, position } = {}) {
      const { sessionId: copied } = await manage(sessionId, "copy", { title, position });
      await select(copied);
    },
    async remove(sessionId) {
      const [key] = opened(sessionId) || [];
      if (key) runners.get(key).stop();
      await manage(sessionId, "delete");
      if (state.saved) set({ saved: state.saved.filter((chat) => chat.id !== sessionId) });
      if (!key) return;
      if (state.shown === key) add({ resume: false });
      drop(key);
      look();
    },
    // Ends every run where it is and hands back what never went out.
    close() {
      const left = [...runners.keys()].flatMap(drop);
      state = { ...state, shown: null, runner: null, open: {} };
      return left;
    },
  };
}
