import { describe, expect, it } from "vitest";

import { MEDIA_KIT_TARGET } from "@/features/moderation/types";

import { kitHiddenIn } from "./moderation";

describe("a kit the team hid (ADR 0095)", () => {
  const decision = (action: string, blockId: string | null) => ({ action, blockId, blockLabel: "Media-Kit", ground: "terms", reason: "…", decidedAt: "2026-12-01T10:00:00Z" });

  it("is read from my_moderation(): a hide_block decision for the kit's own id", () => {
    expect(kitHiddenIn([decision("hide_block", MEDIA_KIT_TARGET)])).toBe(true);
    expect(kitHiddenIn([decision("hide_block", "link-1"), decision("hide_block", MEDIA_KIT_TARGET)])).toBe(true);
  });

  it("is not a block of the same name, another decision, or an answer it cannot read", () => {
    expect(kitHiddenIn([decision("hide_block", "link-1")])).toBe(false);
    expect(kitHiddenIn([decision("unpublish", null)])).toBe(false);
    expect(kitHiddenIn([{ ...decision("hide_block", "mediaKit"), blockLabel: "Media-Kit" }])).toBe(false);
    for (const answer of [[], null, undefined, "hide_block", { action: "hide_block", blockId: MEDIA_KIT_TARGET }, [null, 1]]) expect(kitHiddenIn(answer)).toBe(false);
  });
});
