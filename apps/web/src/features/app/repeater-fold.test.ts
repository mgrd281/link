import { describe, expect, it } from "vitest";

import { afterRemove, firstProblem, FOLD_FROM, focusAfterRemove, openItems, permuteOpen, shiftOpen } from "./repeater-fold";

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
