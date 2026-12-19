import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { initialEditorState, replacing } from "@/features/directions/editor/state";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type * as SiteContext from "./site-context";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
// The form reads the page it is edited on and the kind of page; neither matters here.
vi.mock("./site-context", async (original) => ({ ...(await original<typeof SiteContext>()), useSite: () => ({ doc: { blocks: [] }, site: {} }) }));

import { BlockForm } from "./block-form";
import { imageWithPicture, shortWithPoster } from "./picture-clip";
import { siteReducer, type SiteDoc } from "./site-context";

// ADR 0024: an image block's moving picture plays over its picture, the clip's first frame. Editing the block's link or
// the picture's description keeps the clip; another picture (or none) drops it, so the still never stops matching. A
// short's own clip (ADR 0094) follows the same rule.

const STILL = { src: "sample:ex-motion-lina", alt: "Video: Lina", w: 720, h: 900 };
const UPLOAD = { src: "https://abcd1234.supabase.co/storage/v1/object/public/media/u/2026/a.webp", alt: "Video: Lina", w: 1080, h: 1350 };
const film: BlockOf<"image"> = { id: "film", type: "image", visible: true, highlight: false, image: STILL, url: "https://example.com/book", motion: { src: "sample:motion-lina" } };
const short: BlockOf<"shorts">["items"][number] = { title: "Hot stones", url: "https://example.com/book", poster: { src: "sample:ex-clip-chili-stones", alt: "" }, motion: { src: "sample:motion-chili-stones" } };

describe("an image block's clip in the editor", () => {
  it("stays when the picture's description changes", () => {
    expect(imageWithPicture(film, { ...STILL, alt: "Video: Lina laughs" })).toEqual({ ...film, image: { ...STILL, alt: "Video: Lina laughs" } });
  });

  it("goes with a new picture, and when the picture is removed", () => {
    const { motion: _gone, ...still } = film;
    expect(imageWithPicture(film, UPLOAD)).toEqual({ ...still, image: UPLOAD });
    expect(imageWithPicture(film, { src: "none:", alt: "" })).not.toHaveProperty("motion");
  });

  it("changes nothing for a block without a clip", () => {
    const { motion: _none, ...plain } = film;
    expect(imageWithPicture(plain, UPLOAD)).toEqual({ ...plain, image: UPLOAD });
    expect(imageWithPicture(plain, UPLOAD)).not.toHaveProperty("motion");
  });

  it("a short's own clip follows the same rule", () => {
    expect(shortWithPoster(short, short.poster)).toEqual(short);
    expect(shortWithPoster(short, UPLOAD)).toEqual({ title: "Hot stones", url: "https://example.com/book", poster: UPLOAD });
  });
});

describe("an image block's clip when the edit is saved", () => {
  const profile: Page["profile"] = { username: "lina", displayName: "Lina", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" };
  const doc = (blocks: Block[]): SiteDoc => ({ profile, blocks, sizes: {}, theme: { template: "atelier" } });
  /** The edit sheet's save (block-editor.tsx): the edited block replaces the stored one, as one undoable step. */
  const save = (edited: Block) => siteReducer(initialEditorState(doc([film])), { type: "update", id: film.id, patch: replacing(film, edited) });

  it("keeps the clip after a new link or new words", () => {
    const linked = save({ ...film, url: "https://example.com/termin" });
    expect(linked.present.blocks[0]).toEqual({ ...film, url: "https://example.com/termin" });
    const described = save(imageWithPicture(film, { ...STILL, alt: "Video: Lina laughs" }));
    expect(described.present.blocks[0]).toMatchObject({ motion: { src: "sample:motion-lina" }, image: { alt: "Video: Lina laughs" } });
    // A link taken away keeps it too.
    const { url: _url, ...unlinked } = film;
    expect(save(unlinked).present.blocks[0]).toEqual(unlinked);
  });

  it("drops the clip with a new picture, and an undo brings both back", () => {
    const replaced = save(imageWithPicture(film, UPLOAD));
    expect(replaced.present.blocks[0]).not.toHaveProperty("motion");
    expect(replaced.present.blocks[0]).toMatchObject({ image: UPLOAD, url: "https://example.com/book" });
    expect(siteReducer(replaced, { type: "undo" }).present.blocks[0]).toEqual(film);
  });
});

describe("the image form of a block with a clip", () => {
  const FILES = { de, en, ar } as const;
  const markup = (block: Block, locale: keyof typeof FILES) =>
    renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages: FILES[locale],
        timeZone: "Europe/Berlin",
        onError: (error: Error) => {
          throw error;
        },
        children: createElement(TooltipProvider, { children: createElement(BlockForm, { block, onChange: () => undefined, errors: {} }) }),
      }),
    );
  const HINT = {
    de: "Über diesem Bild läuft ein kurzer Clip, der mit ihm beginnt. Ersetzt du das Bild, wird der Clip entfernt.",
    en: "A short clip plays over this image and starts with it. If you replace the image, the clip is removed.",
    ar: "يعمل فوق هذه الصورة مقطع قصير يبدأ بها، وإذا استبدلتها يُزال المقطع.",
  } as const;

  it("says under the picture that a new one removes the clip, in every language, and only when there is one", () => {
    const { motion: _none, ...plain } = film;
    for (const locale of ["de", "en", "ar"] as const) {
      expect(markup(film, locale), locale).toContain(HINT[locale]);
      expect(markup(plain, locale), locale).not.toContain(HINT[locale]);
    }
    const shorts: Block = { id: "clips", type: "shorts", visible: true, highlight: false, items: [short] };
    expect(markup(shorts, "en")).toContain(HINT.en);
  });
});
