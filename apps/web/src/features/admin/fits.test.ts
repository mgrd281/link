import { describe, expect, it } from "vitest";

import { tileGrid } from "./fits";

/** The share of the row that a column takes at least on a laptop: 30 % leaves room for three, 22 % for four. */
const share = (tiles: number) => /lg:\S*,(\d+)%/.exec(tileGrid(tiles))?.[1];

describe("the grid of the key figures", () => {
  it("fills its rows on a laptop: three beside each other, or four", () => {
    expect([3, 6, 9].map(share)).toEqual(["30", "30", "30"]);
    expect([4, 8].map(share)).toEqual(["22", "22"]);
  });

  it("never asks for a column wider than its box, nor narrower than a word", () => {
    for (const columns of tileGrid(4).match(/repeat\(\S+\)/g) ?? []) expect(columns).toMatch(/minmax\(min\(100%,max\(var\(--spacing-32\),\d+%\)\),1fr\)/);
  });
});
