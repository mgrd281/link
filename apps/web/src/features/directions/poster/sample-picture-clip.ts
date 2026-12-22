import type { BlockOf, Page } from "@linkyo/blocks";

/**
 * The Poster sample with a moving picture in an image block (ADR 0024): `/<locale>/directions/poster?page=picture-clip`.
 * Since Chili Massage's film gave way to his row of clips (22 Dec 2026), no page in the repository gives an image block
 * a clip, and the editor only keeps or drops one, so this sample keeps the block's clip in front of a browser
 * (e2e/picture-clip-app.spec.ts: it waits until it is in view, plays muted from our own server, its button pauses it,
 * reduced motion keeps its still, and its focus ring stands out from the clip). The clip is the example gallery's
 * (Mixkit 4859, credited in assets/examples/CREDITS.md), its still the clip's first frame; the block follows the tour,
 * below the first view on a phone.
 */
export function pictureClipSample(page: Page, locale: string): Page {
  const clip: BlockOf<"image"> = {
    id: "picture-clip",
    type: "image",
    visible: true,
    highlight: false,
    image: {
      src: "sample:ex4-motion-lina",
      alt: ALT[locale === "ar" || locale === "en" ? locale : "de"],
      w: 720,
      h: 900,
    },
    motion: { src: "sample:motion-lina" },
  };
  const at = page.blocks.findIndex((block) => block.id === "tour");
  const blocks =
    at < 0 ? [...page.blocks, clip] : [...page.blocks.slice(0, at + 1), clip, ...page.blocks.slice(at + 1)];
  return { ...page, blocks };
}

const ALT = {
  de: "Video: Eine junge Frau mit schulterlangem braunem Haar und weißer Bluse lächelt in die Kamera.",
  en: "Video: a young woman with shoulder-length brown hair and a white blouse smiles into the camera.",
  ar: "فيديو: امرأة شابة بشعر بني يصل إلى كتفيها وبلوزة بيضاء تبتسم للكاميرا.",
} as const;
