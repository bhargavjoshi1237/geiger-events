import { isDeepStrictEqual } from "node:util";

// A change is a list of edits: { path, value, at?, detail? }. A path starts with "columns" or "metadata" and "#id" picks a list item.
// An edit without a value removes what is there. `at` says where in its list an item goes back.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

export const same = (a, b) => isDeepStrictEqual(plain(a), plain(b));

export const sourceOf = (row) => ({ columns: row, metadata: isObject(row.metadata) ? row.metadata : {} });

const indexOf = (list, step) => list.findIndex((item) => String(item?.id) === step.slice(1));

export function readAt(source, path) {
  let at = source;
  for (const step of path) {
    if (at === null || at === undefined) return undefined;
    if (step.startsWith("#")) at = Array.isArray(at) ? at[indexOf(at, step)] : undefined;
    else at = Object.hasOwn(at, step) ? at[step] : undefined;
  }
  return at;
}

function writeAt(source, [step, ...rest], value, at) {
  if (step.startsWith("#")) {
    const list = Array.isArray(source) ? source : [];
    const index = indexOf(list, step);
    const next = rest.length ? writeAt(list[index], rest, value, at) : value;
    if (index >= 0) return next === undefined ? list.toSpliced(index, 1) : list.with(index, next);
    return next === undefined ? list : list.toSpliced(at ?? list.length, 0, next);
  }
  const next = rest.length ? writeAt(source?.[step], rest, value, at) : value;
  const out = { ...source, [step]: next };
  if (next === undefined) delete out[step];
  return out;
}

export const applyEdits = (source, edits) => edits.reduce((now, edit) => writeAt(now, edit.path, edit.value, edit.at), source);

// Leaves out edits that change nothing, and records what each one replaces.
export function recordEdits(source, edits) {
  const kept = edits.filter((edit) => !same(readAt(source, edit.path), edit.value));
  return {
    edits: kept,
    before: kept.map((edit) => plain({ path: edit.path, value: readAt(source, edit.path), at: edit.at })),
    after: kept.map((edit) => plain({ path: edit.path, value: edit.value, at: edit.at })),
  };
}

// What the database compares and writes: the whole column or settings key behind every edited path. Null means there is none.
export function touched(source, next, paths) {
  const out = { seen: { columns: {}, metadata: {} }, next: { columns: {}, metadata: {} } };
  for (const [root, key] of paths) {
    out.seen[root][key] = source[root][key] ?? null;
    out.next[root][key] = next[root][key] ?? null;
  }
  return out;
}

export function diffObject(path, before, after, detailOf = () => undefined) {
  if (!isObject(before)) return [{ path, value: after }];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !same(before[key], after[key]))
    .map((key) => ({ path: [...path, key], value: after[key], detail: detailOf(key) }));
}

// Key by key inside the settings named in `deep` too, so a later change to one of them doesn't block undoing another.
export const diffParts = (path, before, after, deep) =>
  diffObject(path, before, after).flatMap((edit) => {
    const key = edit.path.at(-1);
    const was = before?.[key] ?? {};
    return edit.path.length > path.length && deep.includes(key) && isObject(was) && isObject(edit.value) ? diffObject(edit.path, was, edit.value) : [edit];
  });

const uniqueIds = (list) => list.every((item) => isObject(item) && item.id != null) && new Set(list.map((item) => String(item.id))).size === list.length;

// Item by item where every item has its own id and the order held, so a later edit elsewhere in the list doesn't block an undo.
export function diffList(path, before, after) {
  const old = Array.isArray(before) ? before : [];
  if (!Array.isArray(before) || !uniqueIds(old) || !uniqueIds(after)) return [{ path, value: after }];
  const ids = (list) => list.map((item) => String(item.id));
  const [oldIds, newIds] = [ids(old), ids(after)];
  const stays = (list, other) => list.filter((id) => other.includes(id));
  if (!same(stays(oldIds, newIds), stays(newIds, oldIds))) return [{ path, value: after }];
  const at = (id) => [...path, `#${id}`];
  return [
    ...oldIds.map((id, i) => ({ path: at(id), value: undefined, at: i })).filter((edit, i) => !newIds.includes(oldIds[i])).reverse(),
    ...oldIds.flatMap((id, i) => (newIds.includes(id) ? diffObject(at(id), old[i], after[newIds.indexOf(id)]) : [])),
    ...newIds.map((id, i) => ({ path: at(id), value: after[i], at: i })).filter((edit, i) => !oldIds.includes(newIds[i])),
  ];
}
