import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { resolveMedia, sampleMedia } from "@/features/directions/shared/media";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import en from "@/messages/en.json";

import { clipStills } from "./clip-stills";

// A clip's still served beside its clip (/media/motion/<key>.<hash>.jpg next to <key>.mp4): known by its size alone, so
// no blurred preview travels in the bundles that hold the sample pictures, and the creator page draws it without one.
// Named by its content, it is served for a year (next.config.ts).

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

const publicFile = (src: string) => join(process.cwd(), "public", ...src.split("/").filter(Boolean));

/** A JPEG's size from its first SOF0/SOF2 marker: [width, height]. */
function jpegSize(file: Buffer): [number, number] {
  const at = file.findIndex((byte, i) => byte === 0xff && (file[i + 1] === 0xc0 || file[i + 1] === 0xc2));
  expect(at).toBeGreaterThan(0);
  return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
}

describe("clip stills served beside their clips", () => {
  it("are JPEGs of their stated size in /media/motion, each named by its content and beside the clip of the same name, with no blurred preview", () => {
    const entries = Object.entries(clipStills);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, still] of entries) {
      expect(key, key).toMatch(/^sample:ex-clip-[a-z0-9-]+$/u);
      expect(still.src, key).toMatch(/^\/media\/motion\/[a-z0-9-]+\.[0-9a-f]{8}\.jpg$/u);
      expect(still.blurDataURL, key).toBeUndefined();
      const file = readFileSync(publicFile(still.src));
      expect(jpegSize(file), key).toEqual([still.width, still.height]);
      // Its name carries the start of its SHA-256: a new still is a new address, so a year's cache never serves an old one.
      expect(still.src.split(".").at(-2), key).toBe(createHash("sha256").update(file).digest("hex").slice(0, 8));
      expect(existsSync(publicFile(still.src.replace(/\.[0-9a-f]{8}\.jpg$/u, ".mp4"))), key).toBe(true);
      // The sample registry resolves the key to it, as any sample picture.
      expect(resolveMedia(key), key).toBe(still);
      expect(Object.hasOwn(sampleMedia, key), key).toBe(true);
    }
  });

  it("leave no older still of theirs beside them, and only such named stills are served for a year", () => {
    const named = new Set(Object.values(clipStills).map((still) => still.src.split("/").at(-1)));
    const keys = new Set([...named].map((name) => name?.replace(/\.[0-9a-f]{8}\.jpg$/u, "")));
    const beside = readdirSync(publicFile("/media/motion")).filter((name) => name.endsWith(".jpg") && keys.has(name.replace(/(\.[0-9a-f]{8})?\.jpg$/u, "")));
    expect(beside.sort()).toEqual([...named].sort());
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    const rule = /source: "(\/media\/motion\/[^"]+)", headers: \[\{ key: "Cache-Control", value: "([^"]+)" \}\]/u.exec(config);
    expect(rule?.[2]).toBe("public, max-age=31536000, immutable");
    // The rule's pattern takes the named stills and nothing else in the folder: no clip, no still without its hash.
    const pattern = new RegExp(`^${(rule?.[1] ?? "").replace(":still(", "(").replaceAll("\\\\", "\\")}$`, "u");
    for (const name of named) expect(`/media/motion/${name ?? ""}`).toMatch(pattern);
    for (const name of ["chili-clip-oil.jpg", "chili-clip-oil.mp4", "lina.mp4", "chili-clip-oil.41350cca.mp4"]) expect(`/media/motion/${name}`).not.toMatch(pattern);
    // Next matches a header rule's source without regard to case (experimental.caseSensitiveRoutes is off), so the rule
    // also takes "x.41350CCA.JPG". Every file in the folder it takes, in any case, must be a registered still whose name
    // carries the start of its own SHA-256: a date-stamped "lina.20261222.jpg" (eight digits are hex too) or a still left
    // out of clip-stills.ts would otherwise be kept a year unchecked.
    const anyCase = new RegExp(pattern.source, "iu");
    const registered = new Map(Object.values(clipStills).map((still) => [still.src, still]));
    for (const name of readdirSync(publicFile("/media/motion"))) {
      const src = `/media/motion/${name}`;
      if (!anyCase.test(src)) continue;
      expect(registered.has(src), `${name} is served for a year but is no registered still (clip-stills.ts)`).toBe(true);
      expect(createHash("sha256").update(readFileSync(publicFile(src))).digest("hex").slice(0, 8), name).toBe(name.split(".").at(-2));
    }
  });

  it("is drawn on a creator page through the optimizer without a blur placeholder", () => {
    const [key, still] = Object.entries(clipStills)[0] ?? [];
    if (!key || !still) throw new Error("no clip still");
    const items: BlockOf<"shorts">["items"] = [{ title: "Book", url: "https://book.example/", poster: { src: key, alt: "Video: a clip" }, motion: { src: "sample:motion-clip" } }];
    const page: Page = {
      profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale: "en" },
      blocks: [{ id: "clips", type: "shorts", visible: true, highlight: false, items }],
    };
    const markup = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "Europe/Berlin",
        children: createElement(PosterRenderer, { page, theme: resolveCreatorTheme({ template: "atelier" }, { rtlScript: false }) }),
      }),
    );
    const img = /<img alt="Video: a clip"[^>]*>/u.exec(markup)?.[0] ?? "";
    expect(img).toContain(`/_next/image?url=${encodeURIComponent(still.src)}`);
    expect(img).not.toContain("blur");
    expect(img).not.toContain("background-image");
  });
});
