import { describe, expect, it } from "vitest";

import { lineRuns, RtlText } from "./og-card";

/** Every text a tree of elements draws, in the order it is written. */
const texts = (node: unknown): string[] => {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (typeof node !== "object" || node === null || !("props" in node)) return [];
  const { props, type } = node as { type: unknown; props: { children?: unknown } };
  return typeof type === "function" ? texts((type as (given: unknown) => unknown)(props)) : texts(props.children);
};

describe("right-to-left lines in share pictures", () => {
  it("puts the full stop after a Latin word at the end of an Arabic sentence, not right of the word", () => {
    expect(lineRuns(["كم", "يكلف", "Linkyo."])).toEqual([
      { kind: "arabic", words: "كم", tail: "" },
      { kind: "arabic", words: "يكلف", tail: "" },
      { kind: "latin", words: "Linkyo", tail: "." },
    ]);
    expect(lineRuns(["مع", "Inter", "Miami", "·", "10"]).map((run) => [run.kind, run.words, run.tail])).toEqual([
      ["arabic", "مع", ""],
      ["latin", "Inter Miami", ""],
      ["sign", "·", ""],
      ["latin", "10", ""],
    ]);
    // The last line of an Arabic text may hold the Latin word alone.
    expect(lineRuns(["Linkyo."], "ما يفعله Linkyo.")).toEqual([{ kind: "latin", words: "Linkyo", tail: "." }]);
  });

  it("keeps the sign with a name that has no Arabic", () => {
    expect(lineRuns(["Mila", "K."])).toEqual([{ kind: "latin", words: "Mila K.", tail: "" }]);
  });

  it("draws no vowel signs or shadda, which Satori puts beside their letter", () => {
    const drawn = texts(RtlText({ text: "كم يكلّف Linkyo.", size: 76, width: 1000 }));
    expect(drawn).toContain("يكلف");
    expect(drawn.join("")).not.toMatch(/[\u064B-\u0652\u0670]/);
    expect(drawn.slice(-2)).toEqual(["Linkyo", "."]);
  });
});
