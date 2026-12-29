// Joins two people's edits of the same saved value: what one typed on top of `base`, and what is stored now. Only a field both changed goes to the one typing.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  // The database doesn't keep the order of keys, and leaves out what is undefined.
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
}

// Forms fill what was never set with an empty value, which isn't something the person typed.
const isBlank = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

const idsOf = (list) => list.map((item) => (isObject(item) && item.id != null ? String(item.id) : null));
const hasIds = (list) => Array.isArray(list) && !idsOf(list).includes(null) && new Set(idsOf(list)).size === list.length;

function joinLists(base, typed, stored) {
  const [before, mine, theirs] = [base, typed, stored].map((list) => new Map(list.map((item) => [String(item.id), item])));
  const shared = (list) => idsOf(list).filter((id) => before.has(id) && mine.has(id));
  const reordered = !same(shared(typed), shared(base));
  const ids = [...new Set([...idsOf(reordered ? typed : stored), ...idsOf(reordered ? stored : typed)])];
  return ids
    // An item either side removed stays removed, unless the one typing just changed it.
    .filter((id) => !before.has(id) || (mine.has(id) && (theirs.has(id) || !same(mine.get(id), before.get(id)))))
    .map((id) => (mine.has(id) && theirs.has(id) ? rebase(before.get(id), mine.get(id), theirs.get(id)) : mine.get(id) ?? theirs.get(id)));
}

export function rebase(base, typed, stored) {
  if (same(typed, base)) return stored;
  if (isBlank(typed) && isBlank(base)) return stored ?? typed;
  if (same(stored, base) || same(stored, typed)) return typed;
  if (isObject(base) && isObject(typed) && isObject(stored)) {
    const keys = [...new Set([...Object.keys(stored), ...Object.keys(typed)])];
    return Object.fromEntries(keys.map((key) => [key, rebase(base[key], typed[key], stored[key])]).filter(([, value]) => value !== undefined));
  }
  if ([base, typed, stored].every(hasIds)) return joinLists(base, typed, stored);
  return typed;
}
