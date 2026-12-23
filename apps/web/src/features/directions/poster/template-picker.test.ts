import { orderTemplates, TEMPLATE_IDS, templatesFor } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { foldable, foldedCard } from "./template-picker";

/** How many cards a laptop shows of `ids` while the grid is folded: four across (a narrow room) and six across. */
function shown(ids: readonly string[], value: string | undefined) {
  const rules = ids.map((id, index) => foldedCard(index, id === value));
  return {
    four: ids.filter((_, index) => !rules[index]?.split(" ").includes("lg:hidden")),
    six: ids.filter((_, index) => rules[index] !== "lg:hidden"),
  };
}

describe("two rows of looks", () => {
  it("shows eight cards four across and twelve six across, and hides no card on a phone", () => {
    const { four, six } = shown(TEMPLATE_IDS, TEMPLATE_IDS[0]);
    expect(four).toEqual(TEMPLATE_IDS.slice(0, 8));
    expect(six).toEqual(TEMPLATE_IDS.slice(0, 12));
    for (const index of TEMPLATE_IDS.keys()) for (const name of foldedCard(index, false)?.split(" ") ?? []) expect(name).toMatch(/^lg:/);
  });

  it("never hides the chosen look, wherever it stands", () => {
    for (const id of TEMPLATE_IDS) {
      const { four, six } = shown(TEMPLATE_IDS, id);
      expect(four, id).toContain(id);
      expect(six, id).toContain(id);
      // Beside it, the cards of the two rows stay: at most one card more (a third row until the next visit).
      expect(four.length, id).toBeLessThanOrEqual(9);
      expect(six.length, id).toBeLessThanOrEqual(13);
    }
  });

  it("with the chosen look first there are exactly two rows", () => {
    for (const id of TEMPLATE_IDS) {
      const { four, six } = shown(orderTemplates([id]), id);
      expect([four.length, six.length], id).toEqual([8, 12]);
      expect(six[0]).toBe(id);
    }
  });

  it("folds only what two rows cannot hold", () => {
    expect(foldable(TEMPLATE_IDS.length)).toBe(true);
    expect(foldable(12)).toBe(false);
    expect(foldable(templatesFor("portfolio").length)).toBe(false);
  });
});
