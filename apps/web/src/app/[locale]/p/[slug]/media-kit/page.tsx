import { isKitOn } from "@linkyo/blocks/media-kit";
import { colorSchemeOf, resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { preloadCreatorFaces } from "@/creator-font-preload";
import { MediaKitPage } from "@/features/media-kit/page";
import { paperStyle } from "@/features/media-kit/paper";
import { previewFooterLinks } from "@/features/previews/credit";
import { previewChrome } from "@/features/previews/preview-chrome";
import { PREVIEWS } from "@/features/previews/registry";
import { loadPreview } from "@/features/previews/server/load";
import { kitCardImage } from "@/features/share/og-meta";
import { NOINDEX } from "@/lib/seo";
import { previewKitAddress, siteUrl } from "@/lib/site-url";

/** The page's language as Open Graph names it (language_TERRITORY), as on the page's own route. */
const OG_LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

interface Props {
  params: Promise<{ locale: string; slug: string }>;
}

/** Every prepared or example page in each of its languages whose kit is on; never a concept (a real public figure). */
export function generateStaticParams() {
  return Object.entries(PREVIEWS).flatMap(([slug, preview]) =>
    preview.concept ? [] : Object.entries(preview.pages).flatMap(([locale, page]) => (isKitOn(page.profile) ? [{ locale, slug }] : [])),
  );
}

// Any other address renders this segment's own "not found" page (with the way to the page), not the site's.
export const dynamicParams = true;
export const revalidate = 300;

async function load(params: Props["params"]) {
  const { locale, slug } = await params;
  const found = await loadPreview(slug, locale);
  // Concepts never get a kit: a real public figure's numbers are theirs to publish.
  if (!found || found.preview.concept || !isKitOn(found.page.profile)) return null;
  return { locale, slug, found };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await load(params);
  if (!loaded) return { robots: NOINDEX };
  const { locale, slug, found } = loaded;
  const t = await getTranslations({ locale, namespace: "mediaKit.meta" });
  const name = found.page.profile.displayName;
  const title = t("title", { name });
  const description = t("description", { name });
  const url = new URL(`/${locale}/p/${slug}/media-kit`, siteUrl()).toString();
  // The kit's own card (./opengraph-image.tsx), named here with an alt of its own ("Elijah Buchan's media kit").
  const images = [kitCardImage(`/${locale}/p/${slug}/media-kit/opengraph-image`, t("imageAlt", { name }))];
  return {
    title: { absolute: title },
    description,
    openGraph: { title, description, type: "profile", siteName: "Linkyo", url, locale: OG_LOCALES[locale] ?? "en_US", images },
    twitter: { card: "summary_large_image", title, description, images },
    // Never indexed (ADR 0095): self-reported figures about a person, and a page that would compete with theirs.
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const loaded = await load(params);
  if (!loaded) return {};
  const theme = resolveCreatorTheme(loaded.found.preview.theme, { rtlScript: loaded.locale === "ar" });
  return { themeColor: theme.palette.bg, colorScheme: colorSchemeOf(theme.palette.mode) };
}

/**
 * The media kit of a prepared or example page (`/<locale>/p/<slug>/media-kit`, ADR 0095), in the page's look and
 * language. A page prepared for a person shows the kit as that person will (`preview`: what they still add, named
 * once; Linkyo's disclaimer); an example shows it as brands would. Static, refreshed every few minutes; it never
 * reads the request.
 */
export default async function ExampleKitRoute({ params }: Props) {
  const loaded = await load(params);
  if (!loaded) notFound();
  const { locale, slug, found } = loaded;
  setRequestLocale(locale);
  const { preview, page } = found;
  const theme = resolveCreatorTheme(preview.theme, { rtlScript: locale === "ar" });
  if (locale === "ar") preloadCreatorFaces(theme, { only: "display" });
  const chrome = await previewChrome({ preview, page, slug, locale, theme, path: "/media-kit" });
  // An address that works today, so a forwarded PDF still leads to the live kit.
  const printAddress = previewKitAddress(locale, slug);
  return (
    <>
      <style>{`html,body{background-color:${theme.palette.bg}}`}</style>
      <MediaKitPage
        page={page}
        theme={theme}
        mode={preview.invite && !preview.sample ? "preview" : "public"}
        base={`/${locale}/p/${slug}`}
        printAddress={printAddress}
        overlay={chrome.badge}
        dock={chrome.dock}
        footerLinks={previewFooterLinks({ slug, preview, locale, path: "/media-kit" })}
        // The verified look on a preview is an example until the team verifies the creator (ADR 0094).
        verifiedExample={preview.verified !== true}
        paper={paperStyle(preview.theme, page.profile.locale, printAddress)}
      />
    </>
  );
}
