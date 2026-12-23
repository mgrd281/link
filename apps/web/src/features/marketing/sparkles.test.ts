import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Sparkles means AI. Where something else is meant (no sign-up needed, the features, templates, a
// team-made page), these screens use another glyph, so the AI mark stays unambiguous once AI ships.
// The creator link-icon catalogue keeps "sparkles": that is a creator's own content.

const SRC = path.resolve(import.meta.dirname, "../..");
const FILES = [
  "features/marketing/features.tsx",
  "features/marketing/mobile-menu.tsx",
  "app/[locale]/templates/page.tsx",
  "features/directions/poster/dashboard.tsx",
  "features/admin/creators-screen.tsx",
];

describe("Sparkles only for AI", () => {
  it.each(FILES)("%s does not draw the AI mark", (file) => {
    const source = readFileSync(path.join(SRC, file), "utf8");
    // Glyphs come from the kit by meaning (D2.4); a direct import would be a lint error, and is looked for all the same.
    expect(source).toMatch(/\bicons\.\w+/);
    expect(source).not.toMatch(/\bicons\.ai\b/);
    expect(source).not.toMatch(/\b(?:Lucide)?Sparkles(?:Icon)?\b/);
  });
});
