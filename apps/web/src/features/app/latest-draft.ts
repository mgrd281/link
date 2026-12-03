/**
 * Edits made while pictures arrive (ADR 0096). A batch of photos lands on the latest draft one by one, while the
 * creator keeps editing. An edit is built from the draft a render showed, which can be older than the latest: a
 * photo arrived after that render, or the edit waited (a replaced picture uploads for seconds). Put on the latest
 * draft as it was built, it would drop the photos that arrived meanwhile. These helpers put an edit on the latest
 * draft instead.
 */

/** Follows an item to what it became after it was changed in its row (an object per change), or undefined. */
export type Successor<T> = (item: T) => T | undefined;

const none = () => undefined;

/**
 * Where `item`, the one at `index` in the list a render showed, is in `current` now: at `index` when it is still
 * there (a repeated object stays told apart by its place), else its first place, else where what it became since
 * stands (`successor`), and -1 when it is gone (removed meanwhile).
 */
export function locate<T>(current: readonly T[], item: T, index: number, successor: Successor<T> = none): number {
  const seen = new Set<T>();
  for (let found: T | undefined = item; found !== undefined && !seen.has(found); found = successor(found)) {
    if (current[index] === found) return index;
    const at = current.indexOf(found);
    if (at >= 0) return at;
    seen.add(found);
  }
  return -1;
}

/**
 * What `item` became last (itself when it was not changed since). A second change from the same older render goes
 * after the first one, so the first change's object leads on to the second's.
 */
export function lastOf<T>(item: T, successor: Successor<T>): T {
  const seen = new Set<T>([item]);
  let last = item;
  for (let after = successor(last); after !== undefined && !seen.has(after); after = successor(last)) {
    seen.add(after);
    last = after;
  }
  return last;
}

/** `current` with `item` (shown at `index`) replaced by `next`; unchanged when the item is gone. */
export function replaceItem<T>(current: readonly T[], item: T, index: number, next: T, successor?: Successor<T>): T[] {
  const at = locate(current, item, index, successor);
  return at < 0 ? [...current] : current.map((candidate, i) => (i === at ? next : candidate));
}

/** `current` without `item` (shown at `index`); unchanged when it is gone already. */
export function removeItem<T>(current: readonly T[], item: T, index: number, successor?: Successor<T>): T[] {
  const at = locate(current, item, index, successor);
  return at < 0 ? [...current] : current.filter((_, i) => i !== at);
}

/** `current` with `item` (shown at `index`) moved `delta` places; unchanged when it is gone or cannot move that far. */
export function moveItem<T>(current: readonly T[], item: T, index: number, delta: number, successor?: Successor<T>): T[] {
  const at = locate(current, item, index, successor);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= current.length) return [...current];
  const next = [...current];
  const [moved] = next.splice(at, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** A draft's own fields, by name. */
const fields = (value: object): Map<string, unknown> => new Map(Object.entries(value));

/**
 * An edit of a whole draft (`before` → `next`, both as a render showed them), put on the `latest` draft, whose
 * list `list` may have grown since: a batch only appends to it. Each field the edit changed takes the edit's value
 * (a field it dropped is dropped); every other field keeps its latest value. When the edit changed the list too,
 * the items that arrived since the render (in `latest`'s list and not in `before`'s) follow the edit's list. Without
 * anything new since the render the edit is taken as it is.
 */
export function onLatest<T extends object>(before: T, next: T, latest: T, list: Extract<keyof T, string>): T {
  if (next === before) return latest;
  if (latest === before) return next;
  const from = fields(before);
  const to = fields(next);
  const result = fields(latest);
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    if (key === list || (Object.is(from.get(key), to.get(key)) && from.has(key) === to.has(key))) continue;
    if (to.has(key)) result.set(key, to.get(key));
    else result.delete(key);
  }
  if (from.get(list) !== to.get(list)) {
    const shown = new Set((from.get(list) as readonly unknown[] | undefined) ?? []);
    const arrived = ((result.get(list) as readonly unknown[] | undefined) ?? []).filter((item) => !shown.has(item));
    const edited = to.get(list) as readonly unknown[] | undefined;
    if (arrived.length > 0) result.set(list, [...(edited ?? []), ...arrived]);
    else if (to.has(list)) result.set(list, edited);
    else result.delete(list);
  }
  return Object.fromEntries(result) as T;
}
