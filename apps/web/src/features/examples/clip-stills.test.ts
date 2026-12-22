import { existsSync, readFileSync } from "node:fs";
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

// A clip's still served beside its clip (/media/motion/<key>.jpg next to <key>.mp4): known by its size alone, so no
// blurred preview travels in the bundles that hold the sample pictures, and the creator page draws it without one.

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
  it("are JPEGs of their stated size in /media/motion, each beside the clip of the same name, with no blurred preview", () => {
    const entries = Object.entries(clipStills);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, still] of entries) {
      expect(key, key).toMatch(/^sample:ex-clip-[a-z0-9-]+$/u);
      expect(still.src, key).toMatch(/^\/media\/motion\/[a-z0-9-]+\.jpg$/u);
      expect(still.blurDataURL, key).toBeUndefined();
      const file = readFileSync(publicFile(still.src));
      expect(jpegSize(file), key).toEqual([still.width, still.height]);
      expect(existsSync(publicFile(still.src.replace(/\.jpg$/u, ".mp4"))), key).toBe(true);
      // The sample registry resolves the key to it, as any sample picture.
      expect(resolveMedia(key), key).toBe(still);
      expect(Object.hasOwn(sampleMedia, key), key).toBe(true);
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
