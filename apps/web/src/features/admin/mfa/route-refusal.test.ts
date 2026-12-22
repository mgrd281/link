import { describe, expect, it } from "vitest";

import { routeRefusal } from "./route-refusal";

const answering = (json: () => Promise<unknown>) => ({ json });

describe("what a refused console route wants first", () => {
  it.each(["mfaRequired", "stepUpRequired"] as const)("reads %s", async (error) => {
    expect(await routeRefusal(answering(() => Promise.resolve({ ok: false, error })))).toBe(error);
  });
  it("reads nothing else as the second step", async () => {
    for (const body of [{ ok: false, error: "forbidden" }, { ok: false }, { error: 7 }, null, "mfaRequired"]) {
      expect(await routeRefusal(answering(() => Promise.resolve(body)))).toBeNull();
    }
    expect(await routeRefusal(answering(() => Promise.reject(new SyntaxError("<"))))).toBeNull();
    expect(await routeRefusal({})).toBeNull();
  });
});
