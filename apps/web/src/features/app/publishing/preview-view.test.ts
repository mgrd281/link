import { describe, expect, it } from "vitest";

import { previewSearch, previewViewFrom, type PreviewView } from "./preview-view";

describe("the view of View my page in the address (ADR 0098)", () => {
  it("opens Live for ?show=live, with or without the question mark and beside other parameters", () => {
    expect(previewViewFrom("?show=live")).toBe("live");
    expect(previewViewFrom("show=live")).toBe("live");
    expect(previewViewFrom("?from=toast&show=live")).toBe("live");
    // The first value counts, as URLSearchParams reads it.
    expect(previewViewFrom("?show=live&show=changes")).toBe("live");
  });

  it("opens the preview with changes for anything else", () => {
    for (const search of ["", "?", "?show=", "?show=changes", "?show=LIVE", "?show=live2", "?shows=live", "?show=%20live", "#show=live"]) {
      expect(previewViewFrom(search), search).toBe("changes");
    }
  });

  it("writes Live as ?show=live and the preview with changes as no query at all", () => {
    expect(previewSearch("live")).toBe("?show=live");
    expect(previewSearch("changes")).toBe("");
  });

  it("reads back what it writes", () => {
    for (const view of ["changes", "live"] as const satisfies readonly PreviewView[]) {
      expect(previewViewFrom(previewSearch(view))).toBe(view);
    }
  });
});
