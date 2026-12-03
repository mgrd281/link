import { describe, expect, it } from "vitest";

import { byDate } from "./show-order";
import { afterRemove, firstProblem, FOLD_FROM, focusAfterRemove, mapOpen, openItems, orderOf, permuteOpen, removalOf, shiftOpen, syncFold, toggleOpen, type FoldState } from "./repeater-fold";

// A long list in the dashboard (a gallery of 50 photos, 100 shows) folds from six items, and only the
// item the creator works on shows its fields (ADR 0096). These helpers decide which, and keep it open
// while the list moves, shrinks or is sorted around it.

const none = { opened: null, added: null, revealed: null };
const sorted = (set: ReadonlySet<number>) => [...set].sort((a, b) => a - b);

describe("openItems", () => {
  it("opens every item below six, as before", () => {
    expect(FOLD_FROM).toBe(6);
    expect(sorted(openItems({ count: 5, from: FOLD_FROM, ...none }))).toEqual([0, 1, 2, 3, 4]);
    expect(sorted(openItems({ count: 5, from: FOLD_FROM, opened: 2, added: null, revealed: null }))).toEqual([0, 1, 2, 3, 4]);
    expect(openItems({ count: 0, from: FOLD_FROM, ...none }).size).toBe(0);
  });

  it("from six opens only the opened, the added and the revealed item", () => {
    expect(openItems({ count: 6, from: FOLD_FROM, ...none }).size).toBe(0);
    expect(sorted(openItems({ count: 6, from: FOLD_FROM, opened: 2, added: null, revealed: null }))).toEqual([2]);
    expect(sorted(openItems({ count: 20, from: FOLD_FROM, opened: 4, added: 19, revealed: 0 }))).toEqual([0, 4, 19]);
    // The same item in two roles is one open item.
    expect(sorted(openItems({ count: 20, from: FOLD_FROM, opened: 3, added: 3, revealed: 3 }))).toEqual([3]);
  });

  it("ignores an index that is not in the list (an item removed meanwhile)", () => {
    expect(sorted(openItems({ count: 8, from: FOLD_FROM, opened: 8, added: -1, revealed: 7 }))).toEqual([7]);
  });
});

describe("firstProblem", () => {
  it("names the first item with a problem: with problems at 3, 7 and 9, item 3", () => {
    const problems = new Set([3, 7, 9]);
    expect(firstProblem(12, (index) => (problems.has(index) ? "Date missing" : null))).toBe(3);
  });

  it("is null when no item has a problem, or there are no items", () => {
    expect(firstProblem(12, () => null)).toBeNull();
    expect(firstProblem(0, () => "Date missing")).toBeNull();
  });

  it("opens only show 1 of twenty pasted ticket links", () => {
    expect(firstProblem(20, () => "Date and city missing")).toBe(0);
  });
});

describe("shiftOpen", () => {
  it("keeps the moved item open, up or down", () => {
    expect(shiftOpen(4, 4, 3)).toBe(3);
    expect(shiftOpen(4, 4, 5)).toBe(5);
    expect(shiftOpen(0, 0, 9)).toBe(9);
  });

  it("shifts the open item when another one moves past it", () => {
    // Item 5 moves up past the open item 4: the open one is now at 5.
    expect(shiftOpen(4, 5, 4)).toBe(5);
    // Item 3 moves down past the open item 4: the open one is now at 3.
    expect(shiftOpen(4, 3, 4)).toBe(3);
    // A move far away from it changes nothing.
    expect(shiftOpen(4, 8, 9)).toBe(4);
    expect(shiftOpen(4, 0, 1)).toBe(4);
    expect(shiftOpen(null, 2, 3)).toBeNull();
  });

  it("follows a splice move over several places", () => {
    const list = ["a", "b", "c", "d", "e", "f"];
    for (const [from, to] of [
      [1, 4],
      [4, 1],
      [0, 5],
      [5, 0],
    ] as const) {
      const moved = [...list];
      const [item] = moved.splice(from, 1);
      moved.splice(to, 0, item!);
      list.forEach((name, open) => expect(moved[shiftOpen(open, from, to)!]).toBe(name));
    }
  });
});

describe("afterRemove", () => {
  it("shifts an item below the removed one up by one", () => {
    expect(afterRemove(5, 2)).toBe(4);
  });

  it("keeps an item above the removed one where it is, and closes the removed one", () => {
    expect(afterRemove(1, 2)).toBe(1);
    expect(afterRemove(2, 2)).toBeNull();
    expect(afterRemove(null, 2)).toBeNull();
  });
});

describe("permuteOpen", () => {
  it("follows its item through a sort (order[newIndex] = oldIndex)", () => {
    const order = [3, 0, 4, 1, 2];
    expect(permuteOpen(0, order)).toBe(1);
    expect(permuteOpen(3, order)).toBe(0);
    expect(permuteOpen(2, order)).toBe(4);
    expect(permuteOpen(null, order)).toBeNull();
    expect(permuteOpen(7, order)).toBeNull();
  });
});

describe("focusAfterRemove", () => {
  it("moves focus to the next row, which now has the removed row's place", () => {
    expect(focusAfterRemove(8, 2)).toBe(2);
    expect(focusAfterRemove(8, 0)).toBe(0);
  });

  it("moves focus to the previous row when the last row went", () => {
    expect(focusAfterRemove(8, 7)).toBe(6);
    expect(focusAfterRemove(2, 1)).toBe(0);
  });

  it("has nowhere to go when the list is now empty", () => {
    expect(focusAfterRemove(1, 0)).toBeNull();
    expect(focusAfterRemove(0, 0)).toBeNull();
  });
});

describe("orderOf", () => {
  const a = { n: "a" };
  const b = { n: "b" };
  const c = { n: "c" };

  it("reads a reorder of the same items as order[newIndex] = oldIndex", () => {
    expect(orderOf([a, b, c], [c, a, b])).toEqual([2, 0, 1]);
    expect(orderOf([a, b, c], [a, b, c])).toEqual([0, 1, 2]);
    expect(orderOf([], [])).toEqual([]);
  });

  it("is null when an item was edited (a new object), added or removed", () => {
    expect(orderOf([a, b, c], [a, { n: "b" }, c])).toBeNull();
    expect(orderOf([a, b], [a, b, c])).toBeNull();
    expect(orderOf([a, b, c], [a, c])).toBeNull();
  });

  it("counts the same object as often as it is in the list", () => {
    expect(orderOf([a, a, b], [b, a, a])).toEqual([2, 0, 1]);
    expect(orderOf([a, b, b], [a, a, b])).toBeNull();
  });

  it("is the permutation Sort by date made (byDate), so the open show follows it", () => {
    const shows = [{ date: "2027-03-01" }, { date: "" }, { date: "2027-01-05" }, { date: "2027-02-10" }];
    const order = byDate(shows);
    const sorted = order.map((from) => shows[from]!);
    expect(orderOf(shows, sorted)).toEqual(order);
    // The show at 3 (10 Feb) was open: after the sort it is the second row.
    expect(permuteOpen(3, orderOf(shows, sorted)!)).toBe(1);
  });
});

describe("removalOf", () => {
  const a = { n: "a" };
  const b = { n: "b" };
  const c = { n: "c" };
  const d = { n: "d" };

  it("reads items taken out of a list as order[newIndex] = oldIndex for the items that stay", () => {
    expect(removalOf([a, b, c, d], [b, d])).toEqual([1, 3]);
    expect(removalOf([a, b, c], [a])).toEqual([0]);
    expect(removalOf([a, b], [])).toEqual([]);
  });

  it("is null for a list that did not only lose items: the same, longer, reordered, or with an edited item", () => {
    expect(removalOf([a, b, c], [a, b, c])).toBeNull();
    expect(removalOf([a, b], [a, b, c])).toBeNull();
    expect(removalOf([a, b, c], [c, a])).toBeNull();
    expect(removalOf([a, b, c], [a, { n: "c" }])).toBeNull();
  });
});

describe("the folded Repeater's state", () => {
  interface Show {
    date: string;
  }
  const shows: Show[] = Array.from({ length: 8 }, (_, index) => ({ date: `2027-01-${String(10 - index).padStart(2, "0")}` }));
  const start = (attempt = 0): FoldState<Show> => ({ items: shows, opened: null, added: null, revealed: null, attempt });
  const noProblem = () => null;

  it("is the same object while nothing changed (no render is wasted)", () => {
    const state = start();
    expect(syncFold(state, shows, 0, noProblem)).toBe(state);
  });

  it("keeps the open items in place when a show is edited (its object is new)", () => {
    const state = { ...start(), opened: 3, added: 7, revealed: 1 };
    const edited = shows.map((show, index) => (index === 3 ? { ...show, date: "2027-05-05" } : show));
    const next = syncFold(state, edited, 0, noProblem);
    expect(next).toMatchObject({ items: edited, opened: 3, added: 7, revealed: 1 });
  });

  it("takes the open items along when the list is reordered from outside (Sort by date)", () => {
    const state = { ...start(), opened: 0, added: 7 };
    const order = byDate(shows);
    const sorted = order.map((from) => shows[from]!);
    const next = syncFold(state, sorted, 0, noProblem);
    // The list was in falling order: sorting reverses it, and each open show keeps its show.
    expect(order).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(next).toMatchObject({ opened: 7, added: 0, revealed: null });
    expect(next.items[next.opened!]).toBe(shows[0]);
  });

  it("takes the open items along when shows are removed from outside (Remove past shows), and closes a removed one", () => {
    const state = { ...start(), opened: 6, added: 1, revealed: 3 };
    // Shows 0 to 3 have ended and go; the open show 6 is now the third row, and the removed ones close.
    const kept = shows.slice(4);
    const next = syncFold(state, kept, 0, noProblem);
    expect(next).toMatchObject({ items: kept, opened: 2, added: null, revealed: null });
    expect(next.items[next.opened!]).toBe(shows[6]);
  });

  it("opens the first show with a problem when the failed saves grow, and keeps it until the next one", () => {
    const problems = new Set([3, 5]);
    const problem = (index: number) => (problems.has(index) ? "Date missing" : null);
    const failed = syncFold(start(), shows, 1, problem);
    expect(failed).toMatchObject({ attempt: 1, revealed: 3 });
    // Fixed meanwhile: it stays open, it does not jump shut.
    problems.delete(3);
    expect(syncFold(failed, shows, 1, problem)).toBe(failed);
    // The next failed save opens the next one to fix.
    expect(syncFold(failed, shows, 2, problem)).toMatchObject({ attempt: 2, revealed: 5 });
    // A save that needs no list fix leaves nothing revealed.
    expect(syncFold(failed, shows, 3, noProblem).revealed).toBeNull();
  });

  it("keeps the item whose field has focus open when a batch makes the list fold (3 photos, then 8)", () => {
    const three = shows.slice(0, 3);
    const below: FoldState<Show> = { items: three, opened: null, added: null, revealed: null, attempt: 0 };
    // Focus was in photo 1's description: photo 1 stays open, the others fold.
    const folded = syncFold(below, shows, 0, noProblem, { from: FOLD_FROM, focused: 0 });
    expect(folded).toMatchObject({ items: shows, opened: 0 });
    expect([...openItems({ count: shows.length, from: FOLD_FROM, ...folded })]).toEqual([0]);
    // Focus elsewhere (or on a row's own buttons, which stay mounted): every row folds, as before.
    expect(syncFold(below, shows, 0, noProblem, { from: FOLD_FROM, focused: null }).opened).toBeNull();
    // A list that was folded already, or that stays below the fold, keeps what it had open.
    const six = { ...start(), items: shows.slice(0, 6), opened: 4 };
    expect(syncFold(six, shows, 0, noProblem, { from: FOLD_FROM, focused: 1 }).opened).toBe(4);
    expect(syncFold(below, shows.slice(0, 5), 0, noProblem, { from: FOLD_FROM, focused: 1 }).opened).toBeNull();
    // An index that is not in the list is never kept open.
    expect(syncFold(below, shows, 0, noProblem, { from: FOLD_FROM, focused: 12 }).opened).toBeNull();
  });

  it("opens nothing when the failed saves go back (another block's form)", () => {
    const state = { ...start(4), revealed: 2 };
    expect(syncFold(state, shows, 0, () => "Date missing")).toMatchObject({ attempt: 0, revealed: 2 });
  });

  it("with twenty pasted ticket links, a failed save opens show 1 only", () => {
    const pasted: Show[] = Array.from({ length: 20 }, () => ({ date: "" }));
    const state = syncFold({ items: pasted, opened: null, added: null, revealed: null, attempt: 0 }, pasted, 1, () => "Date and city missing");
    expect([...openItems({ count: 20, from: FOLD_FROM, ...state })]).toEqual([0]);
  });

  it("toggles: a closed row becomes the opened one, an open row closes whatever kept it open", () => {
    const state = { ...start(), opened: 2, added: 6, revealed: 4 };
    expect(toggleOpen(state, 5, false)).toMatchObject({ opened: 5, added: 6, revealed: 4 });
    expect(toggleOpen(state, 6, true)).toMatchObject({ opened: 2, added: null, revealed: 4 });
    expect(toggleOpen(state, 4, true)).toMatchObject({ opened: 2, added: 6, revealed: null });
    expect(toggleOpen(state, 2, true)).toMatchObject({ opened: null, added: 6, revealed: 4 });
  });

  it("moves every reason to be open the same way (a move, a removal)", () => {
    const state = { ...start(), opened: 2, added: 6, revealed: 4 };
    expect(mapOpen(state, (open) => shiftOpen(open, 6, 5))).toMatchObject({ opened: 2, added: 5, revealed: 4 });
    expect(mapOpen(state, (open) => afterRemove(open, 4))).toMatchObject({ opened: 2, added: 5, revealed: null });
  });
});
