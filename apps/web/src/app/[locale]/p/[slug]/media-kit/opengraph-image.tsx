import { isKitOn } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";

import { kitCard } from "@/features/media-kit/card";
import { PREVIEWS } from "@/features/previews/registry";
import { loadPreview } from "@/features/previews/server/load";
import { OG_SIZE } from "@/features/share/og-meta";
import { kitAddress } from "@/lib/page-url";

/**
 * The link preview of a prepared or example page's media kit (ADR 0095): the kit's own card, in the page's look,
 * with the address the kit will have once its person takes the page over (as the page's own card shows its future
 * address). The kit's metadata names this card itself, with its own alt (./page.tsx, `kitCardImage`); this `alt` is
 * only the fallback Next keeps for the file. Drawn at build time for every kit the route prerenders, never for a
 * concept.
 *
 * It imports nothing that holds a client component (not `previewChrome`'s module, which brings the dock): a picture
 * file's client references join its route's script, and the kit's page code would carry them (ADR 0008).
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";

export function generateStaticParams() {
  return Object.entries(PREVIEWS).flatMap(([slug, preview]) =>
    preview.concept ? [] : Object.entries(preview.pages).flatMap(([locale, page]) => (isKitOn(page.profile) ? [{ locale, slug }] : [])),
  );
}
// A page the team has put online (H3.4) is drawn on its first visit; an unknown slug answers "not found" below.
export const dynamicParams = true;
// Drawn anew like the page. "Not found" is answered below, never thrown: Next keeps a thrown one for a year and without its
// address, so neither the time nor the publish that drops this address would ever bring the card of a page online since.
export const revalidate = 300;

export default async function Image({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const found = await loadPreview(slug, locale);
  if (!found || found.preview.concept || !isKitOn(found.page.profile)) return new Response(null, { status: 404 });
  // An example says what it is, in the card too, as the page's own card does (../opengraph-image.tsx).
  const sample = found.preview.sample;
  const kind = sample?.category
    ? (await getTranslations({ locale, namespace: "examples.categories" }))(sample.category)
    : sample
      ? (await getTranslations({ locale, namespace: "app.welcome.kinds" }))(`${sample.kind}.label`)
      : "";
  const badge = sample ? (await getTranslations({ locale, namespace: "preview" }))("sampleBadge", { kind }) : undefined;
  const theme = resolveCreatorTheme(found.preview.theme, { rtlScript: locale === "ar" });
  // As on the project's card: a team page's protected /p link is never printed.
  const own = Object.hasOwn(PREVIEWS, slug) ? slug : found.preview.username;
  return kitCard({ page: found.page, theme, address: kitAddress(own), badge });
}
