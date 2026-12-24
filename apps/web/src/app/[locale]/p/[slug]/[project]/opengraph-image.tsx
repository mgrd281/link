import { isBlockActive } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";

import { findProject } from "@/features/directions/poster/project-page";
import { sampleLabel } from "@/features/previews/preview-chrome";
import { PREVIEWS } from "@/features/previews/registry";
import { loadPreview } from "@/features/previews/server/load";
import { OG_SIZE, ogProjectCard } from "@/features/share/og-card";
import { pageAddress } from "@/lib/page-url";

/** The link preview of an example's project: its cover, result or title in the example's template, labelled as an example. */
export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = "Linkyo";

export function generateStaticParams() {
  const now = new Date();
  return Object.entries(PREVIEWS).flatMap(([slug, preview]) =>
    Object.entries(preview.pages).flatMap(([locale, page]) =>
      page.blocks.flatMap((block) => (block.type === "project" && isBlockActive(block, now) ? [{ locale, slug, project: block.slug }] : [])),
    ),
  );
}
// Drawn anew like the page. "Not found" is answered below, never thrown: Next keeps a thrown one for a year and without its
// address, so neither the time nor the publish that drops this address would ever bring the card of a page online since.
export const revalidate = 300;

export default async function Image({ params }: { params: Promise<{ locale: string; slug: string; project: string }> }) {
  const { locale, slug, project: projectSlug } = await params;
  const found = await loadPreview(slug, locale);
  const lookup = found ? findProject(found.page, projectSlug) : null;
  if (!found || lookup?.kind !== "found") return new Response(null, { status: 404 });
  const sample = found.preview.sample;
  const t = await getTranslations({ locale, namespace: "preview" });
  const name = found.page.profile.displayName;
  // Like the page's own card: a prepared page's project says it is a preview too (not on a page shown as its owner's).
  const badge = sample
    ? t("sampleBadge", { kind: await sampleLabel(locale, sample) })
    : found.preview.concept
      ? t("conceptBadge", { name })
      : found.preview.bare
        ? undefined
        : t("previewBadge");
  const theme = resolveCreatorTheme(found.preview.theme, { rtlScript: locale === "ar" });
  // A team page's /p link ends in random letters that protect it: its card prints the page's own address instead.
  const own = Object.hasOwn(PREVIEWS, slug) ? slug : found.preview.username;
  return ogProjectCard({ page: found.page, project: lookup.project, theme, address: `${pageAddress(own)}/${lookup.project.slug}`, badge });
}
