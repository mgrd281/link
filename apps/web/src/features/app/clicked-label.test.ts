import type { Block } from "@linkyo/blocks";
import { describe, expect, it, vi } from "vitest";

import { clickedLabel } from "./clicked-label";

const link: Block = { id: "a", type: "link", visible: true, highlight: false, title: "Mein Album", url: "https://example.com/album" };
const words = () => ({ block: vi.fn((block: Block) => (block.type === "link" ? block.title : block.type)), booking: vi.fn(() => "Termin buchen"), removed: vi.fn(() => "Entfernter Block") });

describe("what was clicked, in words", () => {
  it("is the block's own label", () => {
    expect(clickedLabel("a", link, words())).toBe("Mein Album");
  });

  it("is the booking button's title for the derived action, which is no block of the page", () => {
    expect(clickedLabel("booking-action", undefined, words())).toBe("Termin buchen");
  });

  it("says that a block is gone, and asks for no other word", () => {
    const asked = words();
    expect(clickedLabel("b", undefined, asked)).toBe("Entfernter Block");
    expect(asked.block).not.toHaveBeenCalled();
    expect(asked.booking).not.toHaveBeenCalled();
  });

  it("keeps the label of a block that carries the action's name", () => {
    expect(clickedLabel("booking-action", { ...link, id: "booking-action" }, words())).toBe("Mein Album");
  });
});
