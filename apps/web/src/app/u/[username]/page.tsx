import { hasAiContent } from "@linkyo/blocks";
import { bookingView } from "@linkyo/blocks/booking";
import { hasImage } from "@linkyo/blocks/rules";
import { translatedByAi } from "@linkyo/blocks/translations";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { preloadArabicFace, preloadLinkyoFace } from "@/arabic-font-preload";
import { preloadCreatorFaces } from "@/creator-font-preload";
import { openingScript } from "@/features/bookings/opening";
import { autoDark, schemeOf } from "@/features/creator/auto-mode";
import { CreatorLegal, hasCreatorLegal } from "@/features/creator/creator-legal";
import { FanPrivacy } from "@/features/creator/fan-privacy";
import { desktopQrFit, desktopQrShown } from "@/features/creator/desktop-qr";
import { DesktopQrBox } from "@/features/creator/desktop-qr-box";
import { MissingCreatorWords } from "@/features/creator/missing-words";
import { PausedPage } from "@/features/creator/paused-page";
import { cardKey, creatorAlternates, creatorBase, languageLinks, loadCreatorView, missingLanguage, OG_LOCALES, ogAlternateLocales, reportAddress } from "@/features/creator/page-language";
import { cardPage, indexable, searchTexts, signUpBlocks } from "@/features/creator/public-page";
import { browserThemeColor, rootBackground } from "@/features/directions/poster/browser-top";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { documentsView } from "@/features/documents/view";
import { kitFooterLink } from "@/features/media-kit/entry";
import { shownPageAddress } from "@/features/custom-domains/page-address";
import { creatorCardImage } from "@/features/share/og-meta";
import { desktopQrUrl } from "@/lib/desktop-qr-url";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string }>;
}

// Rendered on the first visit, then served from the cache and refreshed at most once a minute (on a quiet page only on
// the visit after the next one). What changes the page drops the cached copy: the dashboard once a change is saved
// (features/account/visitor-news.ts), and whatever takes the page off the web or moves it (features/creator/revalidate.ts).
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  // The key the proxy made (ADR 0124): the name, and the language asked for. Everything below is in the language shown.
  const { username } = await params;
  const view = await loadCreatorView(username);
  if (!view) {
    // Named in the language of the address, as on the site's own "not found".
    const t = await getTranslations({ locale: missingLanguage(username), namespace: "errors.meta" });
    return { title: `${t("notFound")} · Linkyo`, robots: { index: false, follow: false } };
  }
  if (view.moved) return { robots: { index: false, follow: false } };
  const { found } = view;
  const { profile } = found.page;
  // The owner's search title and description (Settings › Sichtbarkeit), else the name and their own
  // line (tagline, else bio), at most 160 characters. A paused page says only its name.
  const { title, description } = searchTexts(profile, found.paused);
  const said = description ? { description } : {};
  // Paused, or "Auf Suchmaschinen zeigen" off: search engines are asked to leave the page out.
  const index = indexable(found);
  // The card (./opengraph-image.tsx) with a text alternative of its own: what it shows, "{name}, {line}"
  // (the owner's search texts in their place, as on the card; audit item 42).
  // One card per language: the main language's at its plain key, a translation's with its language ("mila~en").
  const images = [creatorCardImage(`/u/${cardKey(view)}/opengraph-image`, cardPage(found).profile)];
  // Its own address as canonical, on its own domain while that is its address (ADR 0125), else on linkyo.app: one
  // canonical for both hosts. A page in several languages names each one's address and the plain one as x-default.
  const alternates = creatorAlternates(view);
  const alternateLocale = ogAlternateLocales(view);
  return {
    metadataBase: siteUrl(),
    title,
    ...said,
    icons: { icon: "/favicon.svg" },
    alternates,
    openGraph: {
      title,
      ...said,
      type: "profile",
      siteName: "Linkyo",
      url: alternates.canonical,
      locale: OG_LOCALES[view.language] ?? "de_DE",
      ...(alternateLocale.length > 0 ? { alternateLocale } : {}),
      images,
    },
    twitter: { card: "summary_large_image", title, ...said, images },
    robots: { index, follow: index },
    formatDetection: { telephone: false, email: false, address: false },
    // Machine-readable marking of AI-written content (AI Act Art. 50(2)): an AI block, or a name,
    // tagline or bio an AI draft wrote. The blocks and texts themselves carry data-ai-generated.
    // A language whose texts an AI translation suggested (ADR 0124) counts too: the owner reviewed them, an AI wrote them.
    ...(hasAiContent(found.page) || translatedByAi(view.source.page.profile, view.language) ? { other: { "ai-generated": "partial" } } : {}),
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const found = (await loadCreatorView((await params).username))?.found;
  const base: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
  if (!found) return base;
  const options = { rtlScript: found.page.profile.locale === "ar" };
  const theme = resolveCreatorTheme(found.theme, options);
  const dark = autoDark(found.theme, options);
  // The page's color, or on phones and tablets the bleed hero's own (features/directions/poster/browser-top.ts).
  return { ...base, themeColor: browserThemeColor(found.page.profile, theme, dark), colorScheme: schemeOf(theme, dark) };
}

/** The miss itself, thrown inside the boundary below. */
function Missing(): never {
  notFound();
}

/**
 * A creator's public page at `/<username>`: what they published, in their template and language.
 * Nothing on it sets a cookie or loads from another origin (pictures come through our optimizer).
 * A page in several languages (ADR 0124) is shown in the one its address names (`/en/<username>`), or at the plain
 * address in the visitor's language among its own; a language it does not offer leads to the plain address.
 */
export default async function CreatorRoute({ params }: Props) {
  const { username } = await params;
  const view = await loadCreatorView(username);
  if (!view) {
    // "Not found" is Linkyo's own page, set in Linkyo's face; no other page here hints it (src/arabic-font-preload.ts).
    preloadLinkyoFace();
    // Inside a boundary, so the server's HTML carries the language, the direction and the text, and not Next's bare
    // error document (as `[locale]/[...rest]` explains); the status stays 404. The browser then draws `not-found.tsx`.
    return (
      <Suspense fallback={<MissingCreatorWords locale={missingLanguage(username)} />}>
        <Missing />
      </Suspense>
    );
  }
  if (view.moved) redirect(`/${view.username}`);
  const { found } = view;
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
  // Paused by its owner: the name, the photo and one calm sentence (no block, no counter, noindex above).
  if (found.paused) {
    return (
      <>
        <style>{rootBackground(page.profile, theme, dark)}</style>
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
  // The PDFs are one document in the page's main language (ADR 0124): their miniatures show the page they are made of.
  const documents = await documentsView(view.source.page, {
    base: `/${name}`,
    signposted: theme.layout.headings === "signpost",
    now,
    asOf: found.updatedAt,
    publicAddress: shownPageAddress(name, found.domain),
  });
  // "Media kit for brands" in the footer while the kit is public (ADR 0095): server HTML, no script.
  // The page's own links stay in the language of its address ("/en/mila/hafenlicht"); at the plain address they stay plain.
  const base = creatorBase(view);
  const kit = await kitFooterLink({ page, base, locale });
  // Whether the studio is open right now (ADR 0110 §7): the page is cached, so a few lines of its own script work it out
  // in the visitor's browser. Only a page whose booking block lists opening hours has them.
  const showsOpening = page.blocks.some((block) => bookingView(block)?.hours?.opening);
  const opening = showsOpening ? await openingScript(found.booking?.hours, locale) : null;
  // The report form takes the address on linkyo.app, in the language shown (ADR 0125: Linkyo's own links stay there).
  const address = reportAddress(view);
  // The fan list takes sign-ups here (ADR 0122): sign-up blocks are only left on the page while it is switched on and
  // the legal notice is complete (loadPublicPage). Their forms then post for real and name the page's own notice.
  const fanName = page.profile.displayName.trim() || name;
  const fans = signUpBlocks(page).length > 0 ? { page: name, name: fanName, privacy: "#fan-privacy" } : null;
  return (
    <>
      <style>{rootBackground(page.profile, theme, dark)}</style>
      <PosterRenderer
        page={page}
        theme={theme}
        now={now}
        // Cards of projects with a page of their own lead to /<username>/<slug>.
        projectBase={base}
        documents={documents}
        // "Made with Linkyo" as the server decided (ADR 0121): gone only for a Pro page whose owner switched it off.
        credit={found.credit !== false}
        // The media kit, the imprint below the page (CreatorLegal), Linkyo's privacy notice, the report form with
        // this page's address filled in (DSA Art. 16), and "Made with Linkyo" to the sign-up on Linkyo's own site.
        // The page's languages (ADR 0124), each at its own address, the one shown marked.
        footerLinks={creatorFooterLinks({
          site,
          locale,
          address,
          imprint: hasCreatorLegal(legal) ? "#imprint" : undefined,
          from: name,
          kit,
          languages: await languageLinks(view),
        })}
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
      {opening ? <script data-opening-script="" dangerouslySetInnerHTML={{ __html: opening }} /> : null}
    </>
  );
}
