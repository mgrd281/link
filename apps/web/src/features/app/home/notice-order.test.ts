import { describe, expect, it } from "vitest";

import { homeNotice, type HomeNotice } from "./notice-order";

/** The kinds in the order they are shown, first wins. */
const ORDER: readonly HomeNotice[] = ["proposal", "request", "prepared", "changes"];
const having = (...kinds: readonly HomeNotice[]) => Object.fromEntries(ORDER.map((kind) => [kind, kinds.includes(kind)])) as Record<HomeNotice, boolean>;

describe("Home's one notice", () => {
  it("is none while nothing is waiting", () => {
    expect(homeNotice(having())).toBeNull();
  });

  // Every combination of the four: the first of the order that is there, whatever else waits.
  const cases = Array.from({ length: 2 ** ORDER.length - 1 }, (_, index) => ORDER.filter((_kind, bit) => ((index + 1) >> bit) & 1));
  it.each(cases.map((kinds) => [kinds.join(" + "), kinds] as const))("%s", (_name, kinds) => {
    expect(homeNotice(having(...kinds))).toBe(ORDER.find((kind) => kinds.includes(kind)));
  });

  it("names them in turn as each is dealt with", () => {
    const left = new Set(ORDER);
    const shown: HomeNotice[] = [];
    for (let kind = homeNotice(having(...left)); kind; kind = homeNotice(having(...left))) {
      shown.push(kind);
      left.delete(kind);
    }
    expect(shown).toEqual(["proposal", "request", "prepared", "changes"]);
  });
});
