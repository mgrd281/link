import { hasAiContent } from "@linkyo/blocks";
import { hasImage } from "@linkyo/blocks/rules";
import { colorSchemeOf, resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { CreatorLegal, hasCreatorLegal } from "@/features/creator/creator-legal";
import { FanPrivacy } from "@/features/creator/fan-privacy";
import { desktopQrFit, desktopQrShown } from "@/features/creator/desktop-qr";
import { DesktopQrBox } from "@/features/creator/desktop-qr-box";
import { PausedPage } from "@/features/creator/paused-page";
import { cardPage, indexable, loadPublicPage, searchTexts, signUpBlocks } from "@/features/creator/public-page";
import { browserThemeColor, rootBackground } from "@/features/directions/poster/browser-top";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { documentsView } from "@/features/documents/view";
import { kitFooterLink } from "@/features/media-kit/entry";
import { canonicalPageUrl, shownPageAddress } from "@/features/custom-domains/page-address";
import { creatorCardImage } from "@/features/share/og-meta";
import { desktopQrUrl } from "@/lib/desktop-qr-url";
import { pageUrl } from "@/lib/page-url";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string }>;
}

/** The page's language as Open Graph names it (language_TERRITORY). */
const OG_LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

// Rendered on the first visit, then served from the cache and refreshed at most once a minute:
// saves go from the browser straight to the database, so a change shows up about a minute later
// (on a quiet page, on the visit after the next one). What takes a page off the web or moves it
// (account deleted or suspended, address changed) drops the cached copy at once: features/creator/revalidate.ts.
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
    // Its own domain while that is its address (ADR 0125), else linkyo.app/<username>: one canonical for both hosts.
    alternates: { canonical: canonicalPageUrl(username, found.domain) },
    openGraph: { title, ...said, type: "profile", siteName: "Linkyo", url: canonicalPageUrl(username, found.domain), locale: OG_LOCALES[profile.locale] ?? "de_DE", images },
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
  const theme = resolveCreatorTheme(found.theme, { rtlScript: found.page.profile.locale === "ar" });
  // The page's color, or on phones and tablets the bleed hero's own (features/directions/poster/browser-top.ts).
  return { ...base, themeColor: browserThemeColor(found.page.profile, theme), colorScheme: colorSchemeOf(theme.palette.mode) };
}

/**
 * A creator's public page at `/<username>`: what they published, in their template and language.
 * Nothing on it sets a cookie or loads from another origin (pictures come through our optimizer).
 */
export default async function CreatorRoute({ params }: Props) {
  const { username } = await params;
  const found = await loadPublicPage(username);
  if (!found) notFound();
  const { page, legal } = found;
  const locale = page.profile.locale;
  setRequestLocale(locale);
  const theme = resolveCreatorTheme(found.theme, { rtlScript: locale === "ar" });
  const site = siteUrl().origin;
  // Paused by its owner: the name, the photo and one calm sentence (no block, no counter, noindex above).
  if (found.paused) {
    return (
      <>
        <style>{rootBackground(page.profile, theme)}</style>
        <PausedPage page={page} theme={theme} privacyHref={`${site}/${locale}/datenschutz#creator-pages`} />
      </>
    );
  }
  // One instant per render (ADR 0097): the documents are dated by it and the renderer leaves out the shows that ended
  // by then. The cached read (loadPublicPage) trimmed with its own instant; trimming again is idempotent, so a copy
  // read a moment earlier never shows a typed show that has ended since. Synced shows (ADR 0104) end at their venue
  // by the read's instant: the merged rows carry no zone, so this second trim only applies the 36 hours to them, which
  // never brings one back. The two instants lie milliseconds apart within one request.
  const now = new Date();
  // An application page (Laufbahn) offers its Lebenslauf and Anschreiben as PDFs at /<username>/cv and
  // /<username>/letter (features/documents): their addresses, page counts and miniatures.
  const { username: name } = page.profile;
  const documents = await documentsView(page, {
    base: `/${name}`,
    signposted: theme.layout.headings === "signpost",
    now,
    asOf: found.updatedAt,
    publicAddress: shownPageAddress(name, found.domain),
  });
  // "Media kit for brands" in the footer while the kit is public (ADR 0095): server HTML, no script.
  const kit = await kitFooterLink({ page, base: `/${name}`, locale });
  // The fan list takes sign-ups here (ADR 0122): sign-up blocks are only left on the page while it is switched on and
  // the legal notice is complete (loadPublicPage). Their forms then post for real and name the page's own notice.
  const fanName = page.profile.displayName.trim() || name;
  const fans = signUpBlocks(page).length > 0 ? { page: name, name: fanName, privacy: "#fan-privacy" } : null;
  return (
    <>
      <style>{rootBackground(page.profile, theme)}</style>
      <PosterRenderer
        page={page}
        theme={theme}
        now={now}
        // Cards of projects with a page of their own lead to /<username>/<slug>.
        projectBase={`/${page.profile.username}`}
        documents={documents}
        // "Made with Linkyo" as the server decided (ADR 0121): gone only for a Pro page whose owner switched it off.
        credit={found.credit !== false}
        // The media kit, the imprint below the page (CreatorLegal), Linkyo's privacy notice, the report form with
        // this page's address filled in (DSA Art. 16), and "Made with Linkyo" to the sign-up on Linkyo's own site.
        footerLinks={creatorFooterLinks({ site, locale, address: pageUrl(name), imprint: hasCreatorLegal(legal) ? "#imprint" : undefined, from: name, kit })}
        fans={fans}
      />
      {/* On computers, a QR code of this page (ADR 0101): drawn here on the server with no script, beside the page where
          there is room, else at its end. It stays right after the renderer; the imprint stays the page's last part.
          Counted as "QR code" when scanned (?src=qr). Paused pages returned above, so they never draw it. */}
      {desktopQrShown(page.profile) ? (
        <DesktopQrBox
          url={desktopQrUrl(site, name, undefined, found.domain)}
          config={found.theme}
          theme={theme}
          locale={locale}
          fit={desktopQrFit(theme.layout, { photo: hasImage(page.profile.hero ?? page.profile.avatar), project: false })}
        />
      ) : null}
      <CreatorLegal
        legal={legal}
        theme={theme}
        locale={locale}
        // The fan list's own notice (ADR 0122), where the sign-up form's privacy link leads, right above the imprint.
        before={fans ? <FanPrivacy name={fanName} theme={theme} locale={locale} privacyHref={`${site}/${locale}/datenschutz#fan-list`} /> : null}
      />
    </>
  );
}
