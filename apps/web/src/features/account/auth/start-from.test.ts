import { afterEach, describe, expect, it, vi } from "vitest";

import { KINDS, STARTERS } from "@/features/app/kinds";
import { findLook, LOOKS, PEOPLE_LOOKS } from "@/features/examples/looks";

import { hasTryDraft, TRY_DRAFT_KEY } from "../try-draft-key";
import { startFrom } from "./start-from";

const nothing = { kind: "", look: "", template: "", accent: "" };
const DRAFT = { name: "Juno Kade", links: [], theme: { template: "pulse", accent: "#ff7a00", neutral: "#1b2a4a", tint: 1, pairing: "stage", buttonStyle: "filled", buttonShape: "pill" } };

/** This tab's storage with what the home page's playground left there. */
function waiting(value: string | null) {
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => (key === TRY_DRAFT_KEY ? value : null) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what a new page starts from", () => {
  it("nothing named, or nothing known: nothing", () => {
    expect(startFrom(nothing)).toBeNull();
    expect(startFrom({ kind: "plumberx", look: "nobody-here", template: "nope", accent: "ff7a00" })).toBeNull();
    // Names every object has are nobody's look, kind or template either: a start made of one is refused by the server.
    for (const word of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
      expect(startFrom({ kind: word, look: word, template: word, accent: "ff7a00" }), word).toBeNull();
    }
  });

  it("an example's look, whoever's it is, before anything else named", () => {
    const slugs = [...Object.keys(LOOKS), ...Object.keys(PEOPLE_LOOKS)];
    expect(slugs.length).toBeGreaterThan(20);
    for (const look of slugs) {
      const found = findLook(look);
      expect(startFrom({ kind: "lawyer", look, template: "pulse", accent: "ff7a00" }), look).toEqual({ kind: found?.kind, theme: found?.theme, example: true });
    }
  });

  it("a kind's own look", () => {
    for (const kind of KINDS) expect(startFrom({ ...nothing, kind }), kind).toEqual({ kind, theme: STARTERS[kind].theme, example: false });
  });

  it("a look tried on the home page: its template and accent from the address, the whole of it from the draft", () => {
    expect(startFrom({ ...nothing, template: "pulse", accent: "ff7a00" })).toEqual({ kind: "other", theme: { template: "pulse", accent: "#ff7a00" }, example: false });
    expect(startFrom({ ...nothing, template: "pulse", accent: "ff7" })).toEqual({ kind: "other", theme: { template: "pulse" }, example: false });
    waiting(JSON.stringify(DRAFT));
    expect(startFrom({ ...nothing, template: "pulse", accent: "ff7a00" })).toEqual({ kind: "other", theme: DRAFT.theme, example: false });
    expect(startFrom({ ...nothing, kind: "music", template: "pulse", accent: "ff7a00" })).toEqual({ kind: "music", theme: DRAFT.theme, example: false });
    // The draft counts only where the address says that the look was tried there.
    expect(startFrom({ ...nothing, kind: "music" })).toEqual({ kind: "music", theme: STARTERS.music.theme, example: false });
  });
});

describe("whether a page from the playground waits", () => {
  it("says so without reading it, and says no where the tab keeps nothing", () => {
    waiting(JSON.stringify(DRAFT));
    expect(hasTryDraft()).toBe(true);
    waiting(null);
    expect(hasTryDraft()).toBe(false);
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    expect(hasTryDraft()).toBe(false);
  });
});
