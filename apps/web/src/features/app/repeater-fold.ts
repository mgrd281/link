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
 * The row whose toggle takes focus after a removal, as an index into the list without the removed item:
 * the next row, the previous one when the last row went, and null when the list is now empty.
 */
export function focusAfterRemove(countBefore: number, removed: number): number | null {
  const countAfter = countBefore - 1;
  if (countAfter <= 0) return null;
  return Math.min(Math.max(0, removed), countAfter - 1);
}
