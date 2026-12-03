import type * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DECISIONS, MEDIA_KIT_TARGET } from "@/features/moderation/types";

/*
 * The team's decisions in force on the signed-in account, as the dashboard reads `my_moderation()` (ADR 0092; spec
 * §3.3 of ADR 0101): whether the whole page is off the web, and whether one block is hidden. The answer comes from the
 * database as it is, so every shape the helpers cannot read counts as nothing decided.
 */

const setup = vi.hoisted(() => ({ supabase: false, demo: false, rpc: vi.fn(), effects: false }));
// `effects`: the hooks' effects run as the screen is shown (the server renderer used here runs none).
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof React>();
  return { ...actual, useEffect: (effect: React.EffectCallback, deps?: React.DependencyList) => (setup.effects ? void effect() : actual.useEffect(effect, deps)) };
});
vi.mock("@/lib/supabase/config", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get supabaseEnabled() {
    return setup.supabase;
  },
}));
vi.mock("@/features/account/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  accountStore: {
    get demo() {
      return setup.demo;
    },
  },
}));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: setup.rpc }) }));

const { blockHiddenIn, pageHiddenIn, useMyModeration } = await import("./moderation-state");
const { useKitModeration } = await import("./media-kit/moderation");

beforeEach(() => {
  setup.supabase = false;
  setup.demo = false;
  setup.effects = false;
  setup.rpc.mockReset();
  setup.rpc.mockResolvedValue({ data: [], error: null });
});

/** One decision in force, as `my_moderation()` lists it. */
const decision = (action: string, blockId: string | null) => ({ action, blockId, blockLabel: blockId ? "Link" : null, ground: "terms", reason: "…", decidedAt: "2026-12-01T10:00:00Z" });

/** Answers the helpers cannot read: nothing decided. */
const UNREADABLE: unknown[] = [undefined, null, 0, "unpublish", "suspend", true, {}, { action: "unpublish" }, { action: "hide_block", blockId: "p1" }, [null, 1, "suspend"], [[decision("suspend", null)]]];

describe("pageHiddenIn: the team took the whole page off the web", () => {
  it("is an unpublish or a suspension in force", () => {
    expect(pageHiddenIn([decision("unpublish", null)])).toBe(true);
    expect(pageHiddenIn([decision("suspend", null)])).toBe(true);
    expect(pageHiddenIn([decision("hide_block", "p1"), decision("suspend", null)])).toBe(true);
    // A decision in force is read by its action, whatever else it carries.
    expect(pageHiddenIn([{ action: "unpublish" }])).toBe(true);
  });

  it("is not a hidden block, a dismissal, an empty answer or one it cannot read", () => {
    expect(pageHiddenIn([])).toBe(false);
    expect(pageHiddenIn([decision("hide_block", "p1")])).toBe(false);
    expect(pageHiddenIn([decision("hide_block", MEDIA_KIT_TARGET)])).toBe(false);
    expect(pageHiddenIn([decision("dismiss", null)])).toBe(false);
    expect(pageHiddenIn([decision("Unpublish", null), decision("suspended", null)])).toBe(false);
    for (const answer of UNREADABLE) expect(pageHiddenIn(answer), JSON.stringify(answer)).toBe(false);
  });

  it("knows each of the team's decisions", () => {
    const pageGone = DECISIONS.filter((action) => pageHiddenIn([decision(action, null)]));
    expect(pageGone).toEqual(["unpublish", "suspend"]);
  });
});

describe("blockHiddenIn: the team hid one block", () => {
  it("is a hide_block decision for that block's id", () => {
    expect(blockHiddenIn([decision("hide_block", "p1")], "p1")).toBe(true);
    expect(blockHiddenIn([decision("hide_block", "shop"), decision("hide_block", "p1")], "p1")).toBe(true);
    expect(blockHiddenIn([decision("hide_block", MEDIA_KIT_TARGET)], MEDIA_KIT_TARGET)).toBe(true);
  });

  it("is not another block, another decision, an empty answer or one it cannot read", () => {
    expect(blockHiddenIn([], "p1")).toBe(false);
    expect(blockHiddenIn([decision("hide_block", "shop")], "p1")).toBe(false);
    expect(blockHiddenIn([decision("hide_block", "P1")], "p1")).toBe(false);
    expect(blockHiddenIn([decision("hide_block", null)], "p1")).toBe(false);
    // The whole page off the web is pageHiddenIn's to say, not a hidden block.
    for (const action of ["unpublish", "suspend", "dismiss"]) expect(blockHiddenIn([decision(action, "p1")], "p1"), action).toBe(false);
    for (const answer of UNREADABLE) expect(blockHiddenIn(answer, "p1"), JSON.stringify(answer)).toBe(false);
  });

  it("knows each of the team's decisions", () => {
    expect(DECISIONS.filter((action) => blockHiddenIn([decision(action, "p1")], "p1"))).toEqual(["hide_block"]);
  });
});

describe("useMyModeration: the team's answer, asked once per visit", () => {
  /** The hook's first answer, as a screen renders it before any effect runs. */
  const first = <T>(hook: () => T): T => {
    let seen: T | undefined;
    const Probe = () => {
      seen = hook();
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    return seen as T;
  };

  it("answers at once with nothing hidden in the demo and in builds without real accounts", () => {
    for (const [supabase, demo] of [
      [false, false],
      [false, true],
      [true, true],
    ] as const) {
      setup.supabase = supabase;
      setup.demo = demo;
      const state = first(useMyModeration);
      expect(state.known, `${String(supabase)} ${String(demo)}`).toBe(true);
      expect(pageHiddenIn(state.answer)).toBe(false);
      expect(blockHiddenIn(state.answer, MEDIA_KIT_TARGET)).toBe(false);
      expect(first(useKitModeration)).toEqual({ hidden: false, known: true });
    }
    expect(setup.rpc).not.toHaveBeenCalled();
  });

  it("is not known for a real account until its answer is in (asked once the screen is shown, never while rendering)", () => {
    setup.supabase = true;
    expect(first(useMyModeration)).toEqual({ answer: null, known: false });
    expect(first(useKitModeration)).toEqual({ hidden: false, known: false });
    expect(setup.rpc).not.toHaveBeenCalled();
  });

  it("asks once the screen is shown, and only while enabled: a screen the answer would not change asks nothing (ADR 0101)", () => {
    setup.supabase = true;
    setup.effects = true;
    // "View my page" while its QR box cannot show: a database without my_moderation() yet is not asked in vain.
    expect(first(() => useMyModeration({ enabled: false }))).toEqual({ answer: null, known: false });
    expect(setup.rpc).not.toHaveBeenCalled();
    first(() => useMyModeration({ enabled: true }));
    expect(setup.rpc).toHaveBeenCalledTimes(1);
    expect(setup.rpc).toHaveBeenCalledWith("my_moderation");
    // Enabled unless said otherwise: the media kit's editor asks as before.
    first(useKitModeration);
    expect(setup.rpc).toHaveBeenCalledTimes(2);
    // The demo and builds without real accounts never ask, enabled or not.
    setup.demo = true;
    first(() => useMyModeration({ enabled: true }));
    setup.demo = false;
    setup.supabase = false;
    first(() => useMyModeration({ enabled: true }));
    expect(setup.rpc).toHaveBeenCalledTimes(2);
  });
});
