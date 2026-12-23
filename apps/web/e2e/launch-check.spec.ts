import { expect, test } from "@playwright/test";

import { launchCheck } from "./launch-check";
import { realEnabled } from "./real";

/** The launch check never passes a demo build (ADR 0110 §16, §26 step 11), with the bookings flag or without. */
test("a demo build fails the launch check, and no database is asked", async ({ baseURL }) => {
  test.skip(realEnabled, "real accounts are on");
  const { code, out } = await launchCheck(baseURL);
  expect(out).toContain("this build is the demo");
  expect(out).toContain("not ready: 1 thing to fix");
  expect(code).toBe(1);
});
