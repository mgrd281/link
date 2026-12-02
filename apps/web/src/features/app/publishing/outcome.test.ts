import { describe, expect, it } from "vitest";

import type { PublishError, PublishResult } from "@/features/account/types";

import { publishToastKind, type PublishToastKind } from "./outcome";

const ERRORS: readonly PublishError[] = ["stale", "notManual", "notReady", "suspended", "tooManyRequests", "unavailable", "serverError"];
const RESULTS: readonly PublishResult[] = [
  { ok: true, publishedAt: "2026-12-02T10:00:00Z" },
  { ok: true, publishedAt: null },
  ...ERRORS.map((error): PublishResult => ({ ok: false, error })),
];

describe("publishToastKind", () => {
  it("says Published for a publish that went through on the version the creator saw", () => {
    expect(publishToastKind({ ok: true, publishedAt: "2026-12-02T10:00:00Z" }, false)).toBe("published");
  });

  it("says stale when the page was replaced from elsewhere meanwhile, even though the publish went through", () => {
    expect(publishToastKind({ ok: true, publishedAt: "2026-12-02T10:00:00Z" }, true)).toBe("stale");
  });

  it("never says Published together with a revision move", () => {
    for (const result of RESULTS) expect(publishToastKind(result, true), JSON.stringify(result)).not.toBe("published");
  });

  it("maps each error to its toast: notReady and serverError fail with Try again, 429 says too many", () => {
    const expected: Record<PublishError, PublishToastKind> = {
      stale: "stale",
      notManual: "notManual",
      notReady: "failed",
      suspended: "suspended",
      tooManyRequests: "tooMany",
      unavailable: "unavailable",
      serverError: "failed",
    };
    for (const error of ERRORS) {
      expect(publishToastKind({ ok: false, error }, false), error).toBe(expected[error]);
      expect(publishToastKind({ ok: false, error }, true), error).toBe(expected[error]);
    }
  });
});
