import { describe, expect, it } from "vitest";

import { keptDraft } from "./kept-draft";

/* What a pane of Buchungen remembers while another pane is open: the weekly hours, the two texts. */
describe("a draft that outlives its pane", () => {
  it("comes back while what is saved is still what it began from", () => {
    keptDraft.set("a:week", "mo 9-17", { mo: "9-18" });
    expect(keptDraft.get("a:week", "mo 9-17")).toEqual({ mo: "9-18" });
  });

  it("is dropped once something else was saved, and is never another account's or another part's", () => {
    keptDraft.set("a:week", "mo 9-17", { mo: "9-18" });
    expect(keptDraft.get("a:week", "mo 9-18")).toBeUndefined();
    expect(keptDraft.get("b:week", "mo 9-17")).toBeUndefined();
    expect(keptDraft.get("a:texts", "mo 9-17")).toBeUndefined();
  });
});
