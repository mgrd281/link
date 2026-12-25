import { hasImage } from "@linkyo/blocks/rules";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { preloadArabicFace, preloadLinkyoFace } from "@/arabic-font-preload";
import { preloadCreatorFaces } from "@/creator-font-preload";
import { autoDark, schemeColor, schemeOf, schemeStyle } from "@/features/creator/auto-mode";
import { hasCreatorLegal } from "@/features/creator/creator-legal";
import { desktopQrFit, desktopQrShown } from "@/features/creator/desktop-qr";
import { DesktopQrBox } from "@/features/creator/desktop-qr-box";
import { cardKey, creatorAlternates, creatorBase, languageLinks, loadCreatorView, OG_LOCALES, ogAlternateLocales, reportAddress } from "@/features/creator/page-language";
import { findProject, isAiProject, ProjectPage } from "@/features/directions/poster/project-page";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { kitFooterLink } from "@/features/media-kit/entry";
import { projectCardImage } from "@/features/share/og-meta";
import { desktopQrUrl } from "@/lib/desktop-qr-url";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string; project: string }>;
}

// As the page itself: rendered on the first visit, then served from the cache and refreshed at most
// once a minute (app/u/[username]/page.tsx).
export const revalidate = 60;
export function generateStaticParams(): { username: string; project: string }[] {
  return [];
}

async function load(params: Props["params"]) {
  const { username: key, project: slug } = await params;
  // Cached per request: the layout, the metadata and the page read the database once. The key names the language
  // asked for (ADR 0124); the project is the page's, in the language shown.
  const view = await loadCreatorView(key);
  if (!view) return null;
  const { found, username } = view;
  const lookup = findProject(found.page, slug);
  return lookup ? { username, view, found, lookup } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await load(params);
  if (loaded?.lookup.kind !== "found" || loaded.view.moved) return { robots: { index: false, follow: false } };
  const { view, found, lookup } = loaded;
  const { project } = lookup;
  const { profile } = found.page;
  const title = `${project.title} · ${profile.displayName}`;
  // The project's address in the language of the page's (ADR 0124), with its other languages for search engines, on its
  // own domain while that is the page's address (ADR 0125), else on linkyo.app.
  const alternates = creatorAlternates(view, `/${project.slug}`);
  const url = alternates.canonical;
  const alternateLocale = ogAlternateLocales(view);
  // The project's card (./opengraph-image.tsx) under the page's card key, never a visitor's ranking (ADR 0124): one card
  // per language, the main language's at the plain key.
  const images = [projectCardImage(`/u/${cardKey(view)}/${project.slug}/opengraph-image`, project.title)];
  return {
    metadataBase: siteUrl(),
    title,
    description: project.summary,
    icons: { icon: "/favicon.svg" },
    alternates,
    openGraph: {
      title,
      description: project.summary,
      type: "article",
      siteName: "Linkyo",
      url,
      locale: OG_LOCALES[view.language] ?? "de_DE",
      ...(alternateLocale.length > 0 ? { alternateLocale } : {}),
      images,
    },
    twitter: { card: "summary_large_image", title, description: project.summary, images },
    robots: { index: true, follow: true },
    formatDetection: { telephone: false, email: false, address: false },
    // Machine-readable marking of AI-written content (AI Act Art. 50(2)); the page's root carries it too.
    ...(isAiProject(project) ? { other: { "ai-generated": "partial" } } : {}),
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const loaded = await load(params);
  const base: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
  if (!loaded) return base;
  const options = { rtlScript: loaded.found.page.profile.locale === "ar" };
  const theme = resolveCreatorTheme(loaded.found.theme, options);
  const dark = autoDark(loaded.found.theme, options);
  return { ...base, themeColor: schemeColor(theme, dark), colorScheme: schemeOf(theme, dark) };
}

/**
 * A project's own page at `/<username>/<slug>` (rewritten here by proxy.ts). An earlier address of
 * the project (`was`) answers with a temporary redirect to the current one, as a relative path:
 * an owner may take an old address back, and a cached permanent redirect would then loop. Hidden,
 * scheduled-out and unknown projects answer "not found" with the way back to the page.
 */
export default async function CreatorProjectRoute({ params }: Props) {
  const loaded = await load(params);
  if (!loaded) {
    // "Not found" is Linkyo's own page, set in Linkyo's face; no other page here hints it (src/arabic-font-preload.ts).
    preloadLinkyoFace();
    notFound();
  }
  const { username, view, found, lookup } = loaded;
  // A language the page does not offer at an address of its own: the plain address of the project (ADR 0124).
  if (view.moved) redirect(`/${username}/${lookup.kind === "moved" ? lookup.slug : lookup.project.slug}`);
  // Links stay under the address's language ("/en/mila"), or plain at the plain address.
  const base = creatorBase(view);
  if (lookup.kind === "moved") redirect(`${base}/${lookup.slug}`);
  const { page } = found;
  const locale = page.profile.locale;
  setRequestLocale(locale);
  const theme = resolveCreatorTheme(found.theme, { rtlScript: locale === "ar" });
  preloadCreatorFaces(theme, { only: "display" });
  if (locale === "ar") preloadArabicFace();
  const dark = autoDark(found.theme, { rtlScript: locale === "ar" });
  const site = siteUrl().origin;
  // The page's media kit, as in the page's own footer (ADR 0095).
  const kit = await kitFooterLink({ page, base, locale });
  const suffix = `/${lookup.project.slug}`;
  return (
    <>
      <style>{`html,body{background-color:${theme.palette.bg}}${schemeStyle(theme, dark)}`}</style>
      <ProjectPage
        page={page}
        theme={theme}
        project={lookup.project}
        base={base}
        backHref={`${base}#${lookup.project.slug}`}
        // "Made with Linkyo" as the server decided for the page (ADR 0121).
        credit={found.credit !== false}
        // The creator's imprint lives on their page; the report form names this project's page (DSA
        // Art. 16: the exact address).
        footerLinks={creatorFooterLinks({
          site,
          locale,
          address: reportAddress(view, suffix),
          imprint: hasCreatorLegal(found.legal) ? `${base}#imprint` : undefined,
          from: username,
          kit,
          // The project in the page's other languages (ADR 0124).
          languages: await languageLinks(view, suffix),
        })}
      />
      {/* On computers, a QR code of this project's page (ADR 0101), right after it: at its end, beside the wide
          canvas from 2xl. It holds this project's address, so a scan lands here, counted as "QR code". */}
      {desktopQrShown(page.profile) ? (
        <DesktopQrBox
          url={desktopQrUrl(site, page.profile.username, lookup.project.slug, found.domain)}
          config={found.theme}
          theme={theme}
          locale={locale}
          fit={desktopQrFit(theme.layout, { photo: hasImage(page.profile.hero ?? page.profile.avatar), project: true })}
        />
      ) : null}
    </>
  );
}
