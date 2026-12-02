import type { Block, BlockOf } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { TooltipProvider } from "@linkyo/ui";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
// The form reads the page it is edited on and the kind of page; neither matters to the words below.
vi.mock("./site-context", () => ({ useSite: () => ({ doc: { blocks: [] }, site: {} }) }));

import { BlockForm } from "./block-form";
import type { FieldErrors } from "./validate";

const FILES = { de, en, ar } as const;
/** A missing word or an ICU error fails the test, as it would show a key on the page. */
const fail = (error: Error) => {
  throw error;
};
const base = { visible: true, highlight: false } as const;
const gallery: BlockOf<"gallery"> = { ...base, id: "gallery", type: "gallery", images: [{ src: "https://media.example.com/m/a.jpg", alt: "" }] };

const markup = (block: Block, errors: FieldErrors, locale: keyof typeof FILES = "de") =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: FILES[locale],
      timeZone: "Europe/Berlin",
      onError: fail,
      children: createElement(TooltipProvider, { children: createElement(BlockForm, { block, onChange: () => undefined, errors }) }),
    }),
  );

/** ADR 0096: the caps of the list blocks, in the form's words, with the number from rules.ts. */
describe("the block form and the caps of the list blocks", () => {
  it("says how many photos a gallery holds", () => {
    expect(MAX_GALLERY_IMAGES).toBe(50);
    expect(markup(gallery, {})).toContain("Bis zu 50 Fotos. Deine Vorlage zeigt sie als Reihe oder Raster.");
    expect(markup(gallery, {}, "en")).toContain("Up to 50 photos. Your template shows them as a row or a grid.");
    expect(markup(gallery, {}, "ar")).toContain("حتى 50 صورة. يعرضها قالبك في صف أو شبكة.");
  });

  it("names the cap of a gallery that is over it, in place of the hint", () => {
    const html = markup(gallery, { images: "limits.galleryTooMany" });
    expect(html).toContain("Eine Galerie fasst höchstens 50 Fotos.");
    expect(html).not.toContain("Bis zu 50 Fotos");
    expect(markup(gallery, { images: "limits.galleryTooMany" }, "ar")).toContain("يتسع المعرض لـ 50 صورة على الأكثر.");
  });

  it("has the words for an events block over its cap, with its number, in every language", () => {
    // The events form shows its list's error once the list has a section of its own (a later step of ADR 0096).
    expect(MAX_EVENT_DATES).toBe(100);
    const words = (locale: keyof typeof FILES) =>
      createTranslator({ locale, messages: FILES[locale], namespace: "app.limits", onError: fail })("eventsTooMany", { max: MAX_EVENT_DATES });
    expect(words("de")).toBe("Ein Termine-Block fasst höchstens 100 Shows. Entferne vergangene oder leg einen zweiten Block an.");
    expect(words("en")).toBe("An events block holds at most 100 shows. Remove past ones or add a second block.");
    expect(words("ar")).toBe("تتسع كتلة الفعاليات لـ 100 عرض على الأكثر. احذف العروض السابقة أو أضف كتلة ثانية.");
  });
});
