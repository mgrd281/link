import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";

import { desktopQrAddress, exampleQrUrl } from "@/features/creator/desktop-qr";
import { PREVIEWS } from "@/features/previews/registry";
import { loadPreview } from "@/features/previews/server/load";
import { OG_SIZE, ogCard } from "@/features/share/og-card";
import { siteUrl } from "@/lib/site-url";

/**
 * The link preview of a page: its photo, name and address in its own template. The address is the one the page has
 * today ("linkyo.app/de/p/chilimassage"), as its desktop code says: a prepared page has no short address of its own
 * until it is claimed. The card is kept out of search like the page (next.config.ts, X-Robots-Tag). The page's metadata
 * names this card itself, with "{name}, {tagline}" as its alt (../page.tsx, `creatorCardImage`); this
 * `alt` is only the fallback Next keeps for the file.
 */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";

export function generateStaticParams() {
  return Object.entries(PREVIEWS).flatMap(([slug, preview]) => Object.keys(preview.pages).map((locale) => ({ locale, slug })));
}
// A page the team has put online (H3.4) is drawn on its first visit; an unknown slug answers "not found" below.
export const dynamicParams = true;
// Drawn anew like the page. "Not found" is answered below, never thrown: Next keeps a thrown one for a year and without its
// address, so neither the time nor the publish that drops this address would ever bring the card of a page online since.
export const revalidate = 300;

export default async function Image({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const found = await loadPreview(slug, locale);
  if (!found) return new Response(null, { status: 404 });
  const t = await getTranslations({ locale, namespace: "preview" });
  const name = found.page.profile.displayName;
  // Examples, concept pages and prepared previews say what they are, in the card too: a prepared page is ours, made
  // for someone who has not taken it yet, so a forwarded card never reads as their own page. A page shown as its
  // owner's own (bare) carries no label.
  const sample = found.preview.sample;
  const kind = sample?.category
    ? (await getTranslations({ locale, namespace: "examples.categories" }))(sample.category)
    : sample
      ? (await getTranslations({ locale, namespace: "app.welcome.kinds" }))(`${sample.kind}.label`)
      : "";
  const badge = sample ? t("sampleBadge", { kind }) : found.preview.concept ? t("conceptBadge", { name }) : found.preview.bare ? undefined : t("previewBadge");
  const theme = resolveCreatorTheme(found.preview.theme, { rtlScript: locale === "ar" });
  return ogCard({ page: found.page, theme, address: desktopQrAddress(exampleQrUrl(siteUrl().origin, found.page.profile.locale, slug)), badge });
}
