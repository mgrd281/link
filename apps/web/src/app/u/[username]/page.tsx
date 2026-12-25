import { hasAiContent } from "@linkyo/blocks";
import { bookingView } from "@linkyo/blocks/booking";
import { hasImage } from "@linkyo/blocks/rules";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { preloadArabicFace, preloadLinkyoFace } from "@/arabic-font-preload";
import { preloadCreatorFaces } from "@/creator-font-preload";
import { revokeLink } from "@/features/bookings/manage/revoke-link";
import { openingScript } from "@/features/bookings/opening";
import { autoDark, schemeOf } from "@/features/creator/auto-mode";
import { CreatorLegal, hasCreatorLegal } from "@/features/creator/creator-legal";
import { desktopQrFit, desktopQrShown } from "@/features/creator/desktop-qr";
import { DesktopQrBox } from "@/features/creator/desktop-qr-box";
import { PausedPage } from "@/features/creator/paused-page";
import { cardPage, indexable, loadPublicPage, searchTexts } from "@/features/creator/public-page";
import { browserThemeColor, rootBackground } from "@/features/directions/poster/browser-top";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { documentsView } from "@/features/documents/view";
import { kitFooterLink } from "@/features/media-kit/entry";
import { creatorCardImage } from "@/features/share/og-meta";
import { desktopQrUrl } from "@/lib/desktop-qr-url";
import { pageAddress, pageUrl } from "@/lib/page-url";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string }>;
}

/** The page's language as Open Graph names it (language_TERRITORY). */
const OG_LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

// Rendered on the first visit, then served from the cache and refreshed at most once a minute (on a quiet page only on
// the visit after the next one). What changes the page drops the cached copy: the dashboard once a change is saved
// (features/account/visitor-news.ts), and whatever takes the page off the web or moves it (features/creator/revalidate.ts).
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const found = await loadPublicPage(username);
  if (!found) return { robots: { index: false, follow: false } };
  const { profile } = found.page;
  // The owner's search title and description (Settings › Sichtbarkeit), else the name and their own
  // line (tagline, else bio), at most 160 characters. A paused page says only its name.
  const { title, description } = searchTexts(profile, found.paused);
  const said = description ? { description } : {};
  // Paused, or "Auf Suchmaschinen zeigen" off: search engines are asked to leave the page out.
  const index = indexable(found);
  // The card (./opengraph-image.tsx) with a text alternative of its own: what it shows, "{name}, {line}"
  // (the owner's search texts in their place, as on the card; audit item 42).
  const images = [creatorCardImage(`/u/${username}/opengraph-image`, cardPage(found).profile)];
  return {
    metadataBase: siteUrl(),
    title,
    ...said,
    icons: { icon: "/favicon.svg" },
    alternates: { canonical: pageUrl(username) },
    openGraph: { title, ...said, type: "profile", siteName: "Linkyo", url: pageUrl(username), locale: OG_LOCALES[profile.locale] ?? "de_DE", images },
    twitter: { card: "summary_large_image", title, ...said, images },
    robots: { index, follow: index },
    formatDetection: { telephone: false, email: false, address: false },
    // Machine-readable marking of AI-written content (AI Act Art. 50(2)): an AI block, or a name,
    // tagline or bio an AI draft wrote. The blocks and texts themselves carry data-ai-generated.
    ...(hasAiContent(found.page) ? { other: { "ai-generated": "partial" } } : {}),
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const { username } = await params;
  const found = await loadPublicPage(username);
  const base: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
  if (!found) return base;
  const options = { rtlScript: found.page.profile.locale === "ar" };
  const theme = resolveCreatorTheme(found.theme, options);
  const dark = autoDark(found.theme, options);
  // The page's color, or on phones and tablets the bleed hero's own (features/directions/poster/browser-top.ts).
  return { ...base, themeColor: browserThemeColor(found.page.profile, theme, dark), colorScheme: schemeOf(theme, dark) };
}

/**
 * A creator's public page at `/<username>`: what they published, in their template and language.
 * Nothing on it sets a cookie or loads from another origin (pictures come through our optimizer).
 */
export default async function CreatorRoute({ params }: Props) {
  const { username } = await params;
  const found = await loadPublicPage(username);
  if (!found) {
    // "Not found" is Linkyo's own page, set in Linkyo's face; no other page here hints it (src/arabic-font-preload.ts).
    preloadLinkyoFace();
    notFound();
  }
  const { page, legal } = found;
  const locale = page.profile.locale;
  setRequestLocale(locale);
  const theme = resolveCreatorTheme(found.theme, { rtlScript: locale === "ar" });
  // The name is set in the display face: it comes next to the CSS, on an Arabic page with its text face, which has no
  // fallback of the same width. No other face is hinted (creator-font-preload.ts).
  preloadCreatorFaces(theme, { only: "display" });
  if (locale === "ar") preloadArabicFace();
  // Its dark twin, when the owner switched "dark in dark mode" on: one CSS rule beside the light page (auto-mode.ts).
  const dark = autoDark(found.theme, { rtlScript: locale === "ar" });
  const site = siteUrl().origin;
  const revoke = found.booking?.withdraw ? await revokeLink(locale, page.profile.username, site) : undefined;
  // Paused by its owner: the name, the photo and one calm sentence (no block, no counter, noindex above).
  if (found.paused) {
    return (
      <>
        <style>{rootBackground(page.profile, theme, dark)}</style>
        <PausedPage page={page} theme={theme} privacyHref={`${site}/${locale}/datenschutz#creator-pages`} revoke={revoke} />
      </>
    );
  }
  // One instant per render (ADR 0097): the documents are dated by it and the renderer leaves out the shows that ended
  // by then. The cached read (loadPublicPage) trimmed with its own instant; trimming again is idempotent, so a copy
  // read a moment earlier never shows a show that has ended since.
  const now = new Date();
  // An application page (Laufbahn) offers its Lebenslauf and Anschreiben as PDFs at /<username>/cv and
  // /<username>/letter (features/documents): their addresses, page counts and miniatures.
  const { username: name } = page.profile;
  const documents = await documentsView(page, {
    base: `/${name}`,
    signposted: theme.layout.headings === "signpost",
    now,
    asOf: found.updatedAt,
    publicAddress: pageAddress(name),
  });
  // "Media kit for brands" in the footer while the kit is public (ADR 0095): server HTML, no script.
  const kit = await kitFooterLink({ page, base: `/${name}`, locale });
  // Whether the studio is open right now (ADR 0110 §7): the page is cached, so a few lines of its own script work it out
  // in the visitor's browser. Only a page whose booking block lists opening hours has them.
  const showsOpening = page.blocks.some((block) => bookingView(block)?.hours?.opening);
  const opening = showsOpening ? await openingScript(found.booking?.hours, locale) : null;
  return (
    <>
      <style>{rootBackground(page.profile, theme, dark)}</style>
      <PosterRenderer
        page={page}
        theme={theme}
        now={now}
        // Cards of projects with a page of their own lead to /<username>/<slug>.
        projectBase={`/${page.profile.username}`}
        documents={documents}
        // "Vertrag widerrufen" while paid appointments are offered (§ 356a BGB), the media kit, the imprint below the page
        // (CreatorLegal), Linkyo's privacy notice, the report form with this page's address filled in (DSA Art. 16), and
        // "Made with Linkyo" to the sign-up on Linkyo's own site.
        footerLinks={creatorFooterLinks({ site, locale, address: pageUrl(name), imprint: hasCreatorLegal(legal) ? "#imprint" : undefined, from: name, kit, revoke })}
      />
      {/* On computers, a QR code of this page (ADR 0101): drawn here on the server with no script, beside the page where
          there is room, else at its end. It stays right after the renderer; the imprint stays the page's last part.
          Counted as "QR code" when scanned (?src=qr). Paused pages returned above, so they never draw it. */}
      {desktopQrShown(page.profile) ? (
        <DesktopQrBox
          url={desktopQrUrl(site, name)}
          config={found.theme}
          theme={theme}
          locale={locale}
          fit={desktopQrFit(theme.layout, { photo: hasImage(page.profile.hero ?? page.profile.avatar), project: false })}
        />
      ) : null}
      <CreatorLegal legal={legal} theme={theme} locale={locale} />
      {opening ? <script data-opening-script="" dangerouslySetInnerHTML={{ __html: opening }} /> : null}
    </>
  );
}
