import { describe, expect, it } from "vitest";

import { cn, CREATOR_COLORS } from "../src/lib/cn";

describe("cn (tailwind-merge with the Linkyo theme)", () => {
  it("keeps the last creator role of each kind (the creator tone, ADR 0127)", () => {
    expect(cn("bg-creator-surface", "bg-creator-accent")).toBe("bg-creator-accent");
    expect(cn("text-creator-fg", "text-creator-fg-muted")).toBe("text-creator-fg-muted");
    expect(cn("text-creator-accent-text", "text-creator-accent-fg")).toBe("text-creator-accent-fg");
    expect(cn("border-creator-line", "border-creator-line-strong")).toBe("border-creator-line-strong");
    expect(cn("border-creator-line-strong", "border-creator-accent-edge")).toBe("border-creator-accent-edge");
    expect(cn("bg-creator-surface-2", "bg-creator-spot")).toBe("bg-creator-spot");
    expect(cn("rounded-creator-button", "rounded-creator-card")).toBe("rounded-creator-card");
    expect(cn("rounded-md", "rounded-creator-card")).toBe("rounded-creator-card");
    expect(cn("font-sans", "font-creator-body")).toBe("font-creator-body");
    // A product role and a creator role of the same kind: the caller's creator class wins.
    expect(cn("bg-surface text-fg border-line", "bg-creator-surface text-creator-fg border-creator-line-strong")).toBe(
      "bg-creator-surface text-creator-fg border-creator-line-strong",
    );
  });

  it("never lets a size cancel a colour, the v3 roles included", () => {
    for (const role of ["text-label", "text-eyebrow", "text-prose", "text-title-lg", "text-display-hero", "text-small"]) {
      expect(cn(role, "text-creator-fg")).toBe(`${role} text-creator-fg`);
      expect(cn("text-creator-fg-muted", role)).toBe(`text-creator-fg-muted ${role}`);
    }
    expect(cn("text-small", "text-label")).toBe("text-label");
    expect(cn("text-h1", "text-display-hero")).toBe("text-display-hero");
  });

  it("knows the radius roles and the token utilities of the build", () => {
    expect(cn("rounded-md", "rounded-control")).toBe("rounded-control");
    expect(cn("rounded-lg", "rounded-card")).toBe("rounded-card");
    expect(cn("rounded-xl", "rounded-sheet")).toBe("rounded-sheet");
    expect(cn("rounded-full", "rounded-chip")).toBe("rounded-chip");
    expect(cn("uppercase", "uppercase-latin")).toBe("uppercase-latin");
    expect(cn("uppercase-latin", "normal-case")).toBe("normal-case");
    // Only on pages in another language: it never replaces the element's own face.
    expect(cn("font-creator-display", "font-arabic-island")).toBe("font-creator-display font-arabic-island");
    expect(cn("tracking-tight", "tracking-snug")).toBe("tracking-snug");
  });

  it("lists every creator colour the token build emits", async () => {
    const { readFileSync } = await import("node:fs");
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const css = readFileSync(require.resolve("@linkyo/tokens/tailwind.css"), "utf8");
    const emitted = [...css.matchAll(/--color-(creator-[\w-]+):/g)].map(([, name]) => name).sort();
    expect([...CREATOR_COLORS].sort()).toEqual(emitted);
  });
});
