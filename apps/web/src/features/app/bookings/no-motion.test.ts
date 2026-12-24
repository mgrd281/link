import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * Plan B6 (DW14): the setup sheet, Home's booking task and card, the booking block's fields and the preview's renderer
 * add no motion of their own. What moves is the kit's (the sheet, the tabs' fade in `features/app/tabs.tsx`); these
 * files may change colour on hover, nothing more. What Home itself does so that nothing jumps when the answer about
 * bookings comes is not theirs: ../home/steady.ts, measured in e2e/home-steady-app.spec.ts.
 */

const FILES = ["./setup-sheet.tsx", "./booking-fields.tsx", "../home/booking-home.tsx", "../home/next-step.tsx", "../preview-renderer.tsx"];

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

describe("plan B6's screens add no motion (DW14)", () => {
  for (const file of FILES) {
    it(file, () => {
      const source = read(file);
      expect(source).not.toMatch(/\banimate-|@keyframes|\.animate\(|motion-safe:|transition-\[|transition-(?:all|transform|opacity|shadow)\b|\btransition(?=[\s"'`])/);
      // Every transition there is a colour's.
      for (const match of source.matchAll(/\btransition-[\w-]+/g)) expect(match[0]).toBe("transition-colors");
    });
  }
});
