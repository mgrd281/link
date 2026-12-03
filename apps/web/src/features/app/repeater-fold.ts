/**
 * Which items of a long list in the dashboard's `Repeater` are open (ADR 0096). From `FOLD_FROM`
 * items a list folds: each item is a row with its name, and only a few show their fields, so a gallery
 * of 50 photos or 100 shows does not make a sheet tens of thousands of pixels tall with hundreds of
 * inputs. Indexes here are positions in the list; these helpers keep an open item open while the list
 * changes around it.
 */

/** From this many items a list folds; below it every item is open, as before. */
export const FOLD_FROM = 6;

/**
 * The items whose fields show. Below `from` items, all of them. From `from` on, only: the item the
 * creator opened (`opened`), the item just added (`added`) and the first item with a problem at the
 * last failed save (`revealed`). An index outside the list is ignored.
 */
export function openItems(input: { count: number; from: number; opened: number | null; added: number | null; revealed: number | null }): ReadonlySet<number> {
  const { count, from, opened, added, revealed } = input;
  if (count < from) return new Set(Array.from({ length: Math.max(0, count) }, (_, index) => index));
  return new Set([opened, added, revealed].filter((index): index is number => index !== null && Number.isInteger(index) && index >= 0 && index < count));
}

/** The first item with a problem (twenty pasted ticket links: only show 1 opens), or null when none has one. */
export function firstProblem(count: number, problem: (index: number) => string | null): number | null {
  for (let index = 0; index < count; index += 1) if (problem(index) !== null) return index;
  return null;
}

/**
 * Where the open item is after the item at `from` moved to `to` (taken out, then put back at `to`):
 * the moved item itself stays open, and an item it passed shifts one place towards where it came from.
 */
export function shiftOpen(open: number | null, from: number, to: number): number | null {
  if (open === null) return null;
  if (open === from) return to;
  if (from < to && open > from && open <= to) return open - 1;
  if (to < from && open >= to && open < from) return open + 1;
  return open;
}

/** Where the open item is after the item at `removed` went: closed when it was the one, one up when it was below it. */
export function afterRemove(open: number | null, removed: number): number | null {
  if (open === null || open === removed) return null;
  return open > removed ? open - 1 : open;
}

/** Where the open item is after a sort, given `order[newIndex] = oldIndex` (`byDate`): it follows its item. */
export function permuteOpen(open: number | null, order: readonly number[]): number | null {
  if (open === null) return null;
  const index = order.indexOf(open);
  return index === -1 ? null : index;
}

/**
 * The row that takes focus after a removal (its toggle, or its name while the list is not folded), as an index
 * into the list without the removed item: the next row, the previous one when the last row went, and null when the
 * list is now empty.
 */
export function focusAfterRemove(countBefore: number, removed: number): number | null {
  const countAfter = countBefore - 1;
  if (countAfter <= 0) return null;
  return Math.min(Math.max(0, removed), countAfter - 1);
}

/**
 * How a list was reordered from outside the list (Sort by date), as `order[newIndex] = oldIndex`, when `after`
 * holds exactly the items of `before` (the same objects, each as often) in any order; null when an item was
 * added, removed or replaced (an edit makes a new object), so the open items stay where they are.
 */
export function orderOf<T>(before: readonly T[], after: readonly T[]): number[] | null {
  if (before.length !== after.length) return null;
  const places = new Map<T, number[]>();
  before.forEach((item, index) => {
    const list = places.get(item);
    if (list) list.push(index);
    else places.set(item, [index]);
  });
  const order: number[] = [];
  for (const item of after) {
    const index = places.get(item)?.shift();
    if (index === undefined) return null;
    order.push(index);
  }
  return order;
}

/**
 * How a list lost items from outside the list ("Remove past shows", ADR 0097), as `order[newIndex] = oldIndex`, when
 * `after` is `before` with some items taken out and the others in their order (the same objects); null for anything
 * else, a reorder (`orderOf`) included.
 */
export function removalOf<T>(before: readonly T[], after: readonly T[]): number[] | null {
  if (after.length >= before.length) return null;
  const order: number[] = [];
  let from = 0;
  for (const item of after) {
    while (from < before.length && before[from] !== item) from += 1;
    if (from === before.length) return null;
    order.push(from);
    from += 1;
  }
  return order;
}

/** Why items are open in a folded list: the one the creator opened, the one just added, the one a failed save revealed. */
export interface FoldOpen {
  readonly opened: number | null;
  readonly added: number | null;
  readonly revealed: number | null;
}

/** What a folded `Repeater` keeps between renders: the list its indexes belong to and the save attempts it has seen. */
export interface FoldState<T> extends FoldOpen {
  readonly items: readonly T[];
  readonly attempt: number;
}

/** Each reason for an item to be open, moved the same way (an item moved, removed, or the list sorted). */
export function mapOpen<S extends FoldOpen>(state: S, move: (open: number | null) => number | null): S {
  return { ...state, opened: move(state.opened), added: move(state.added), revealed: move(state.revealed) };
}

/**
 * The fold state for the list the form now passes. A reorder made outside the list (`orderOf`) or items taken out
 * of it there (`removalOf`) take the open items along (`permuteOpen`; a removed one closes); any other change keeps
 * them where they are. When the form's failed saves grew
 * (`attempt`), the first item with a problem opens and stays open until the next failed save; when they went
 * back (another block), nothing opens. When the list grew from below `keep.from` to `keep.from` or more from outside
 * (a gallery's batch) while focus was in an item's fields (`keep.focused`), that item stays open, so the field the
 * creator types in stays on the page. Returns `state` itself when nothing changed.
 */
export function syncFold<T>(
  state: FoldState<T>,
  items: readonly T[],
  attempt: number,
  problem: (index: number) => string | null,
  keep?: { from: number; focused: number | null },
): FoldState<T> {
  let next = state;
  if (next.items !== items) {
    const folds = keep !== undefined && next.items.length < keep.from && items.length >= keep.from;
    const order = orderOf(next.items, items) ?? removalOf(next.items, items);
    next = order ? { ...mapOpen(next, (open) => permuteOpen(open, order)), items } : { ...next, items };
    const focused = keep?.focused ?? null;
    if (folds && focused !== null && focused >= 0 && focused < items.length) next = { ...next, opened: focused };
  }
  if (next.attempt !== attempt) next = { ...next, attempt, revealed: attempt > next.attempt ? firstProblem(items.length, problem) : next.revealed };
  return next;
}

/**
 * A row's toggle pressed: an open item closes, whatever kept it open (so a revealed or just-added item can be
 * folded away too); a closed item becomes the one the creator opened, which closes the one opened before.
 */
export function toggleOpen<S extends FoldOpen>(state: S, index: number, open: boolean): S {
  if (!open) return { ...state, opened: index };
  const close = (value: number | null) => (value === index ? null : value);
  return mapOpen(state, close);
}
