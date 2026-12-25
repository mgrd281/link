import { hasImage } from "@linkyo/blocks/rules";
import { LANGUAGE_NAMES } from "@linkyo/blocks/translations";
import { colorSchemeOf } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { preloadCreatorFaces } from "@/creator-font-preload";
import { withExampleFlowLink } from "@/features/bookings/examples";
import { desktopQrFit, desktopQrShown, exampleQrUrl } from "@/features/creator/desktop-qr";
import { DesktopQrBox } from "@/features/creator/desktop-qr-box";
import { browserThemeColor, rootBackground } from "@/features/directions/poster/browser-top";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { documentsView } from "@/features/documents/view";
import { kitFooterLink } from "@/features/media-kit/entry";
import { renderChiliSection } from "@/features/previews/chili-sections";
import { ChiliHeader, studioPrefix } from "@/features/previews/chili-header";
import { renderChiliList } from "@/features/previews/chili-prices";
import { ChiliRating } from "@/features/previews/chili-reviews";
import { resolvePreviewTheme } from "@/features/previews/chili-theme";
import studio from "@/features/previews/chili.module.css";
import { previewFooterLinks } from "@/features/previews/credit";
import { previewChrome, sampleLabel } from "@/features/previews/preview-chrome";
import { PREVIEWS } from "@/features/previews/registry";
import { rotationTurn, withRotationClip } from "@/features/previews/rotation";
import { creatorCardImage } from "@/features/share/og-meta";
import { RotationAddress } from "@/features/previews/rotation-address";
import { ROTATION_PARAM } from "@/features/previews/rotation-param";
import { loadPreview } from "@/features/previews/server/load";
import { bookingsEnabled } from "@/lib/flags";
import { siteUrl } from "@/lib/site-url";

import "../../../creator-motion.css";

/** The page's language as Open Graph names it (language_TERRITORY). */
const OG_LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

interface Props {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export function generateStaticParams() {
  return Object.entries(PREVIEWS).flatMap(([slug, preview]) =>
    Object.keys(preview.pages).map((locale) => ({ locale, slug })),
  );
}

// Other addresses are rendered on request: an example asked for in another language answers with a
// permanent redirect to its own (below), anything else "not found".
export const dynamicParams = true;
// Re-rendered every few minutes so day-relative details (tonight's live) stay current.
export const revalidate = 300;

/**
 * Where an example page lives when it is asked for in a language it does not have (W-09): examples
 * exist in their own language only, so /en/p/ronja-feldkamp leads to /de/p/ronja-feldkamp. Only
 * examples move: a private preview stays "not found" in other languages.
 */
function exampleHome(slug: string, locale: string): string | null {
  const preview = Object.hasOwn(PREVIEWS, slug) ? PREVIEWS[slug] : undefined;
  if (!preview?.sample || preview.pages[locale as keyof typeof preview.pages]) return null;
  const own = Object.keys(preview.pages)[0];
  return own ? `/${own}/p/${slug}` : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const found = await loadPreview(slug, locale);
  if (!found) return {};
  const t = await getTranslations({ locale, namespace: "preview" });
  const sample = found.preview.sample;
  const label = sample ? await sampleLabel(locale, sample) : "";
  const { profile } = found.page;
  const name = profile.displayName;
  // WhatsApp, iMessage and LinkedIn print og:title and og:description under the card: the person's
  // name comes first, and examples and concepts still say what they are.
  // A page shown as the person's own (bare) is titled like one: the name, then the role.
  const own = found.preview.bare ? [name, profile.tagline?.trim()].filter(Boolean).join(" · ") : null;
  const ogTitle = own ?? (sample ? t("ogTitle.sample", { name, kind: label }) : found.preview.concept ? t("ogTitle.concept", { name }) : t("ogTitle.prepared", { name }));
  // Their own line (tagline, else bio); without one the site's description stays.
  const line = [profile.tagline, profile.bio].map((text) => text?.trim() ?? "").find(Boolean) ?? "";
  const description = line.length > 160 ? `${line.slice(0, 159).trimEnd()}…` : line;
  const said = description ? { description } : {};
  // The card (./opengraph-image.tsx) with a text alternative of its own: "{name}, {tagline}" (audit item 42).
  const images = [creatorCardImage(`/${locale}/p/${slug}/opengraph-image`, profile)];
  return {
    title: {
      absolute: own ?? (sample ? t("sampleTitle", { name, kind: label }) : found.preview.concept ? t("conceptTitle", { name }) : t("title", { name })),
    },
    ...said,
    openGraph: { title: ogTitle, ...said, type: "profile", siteName: "Linkyo", locale: OG_LOCALES[locale] ?? "en_US", images },
    twitter: { card: "summary_large_image", title: ogTitle, ...said, images },
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const { locale, slug } = await params;
  const found = await loadPreview(slug, locale);
  if (!found) return {};
  const theme = resolvePreviewTheme(slug, found.preview.theme, locale);
  // The page's color, or on phones and tablets the bleed hero's own (features/directions/poster/browser-top.ts).
  return { themeColor: browserThemeColor(found.page.profile, theme), colorScheme: colorSchemeOf(theme.palette.mode) };
}

/**
 * A creator page prepared for one person, clearly labelled as a private preview, or an example page
 * for a kind of creator (a fictional person), labelled as an example.
 */
export default async function PreviewRoute({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  // One instant per render: an example's show dates roll to it (ADR 0097), the renderer leaves out the shows that ended
  // by it, and its documents are dated by it.
  const now = new Date();
  const found = await loadPreview(slug, locale, now);
  if (!found) {
    const home = exampleHome(slug, locale);
    if (home) permanentRedirect(home);
    notFound();
  }
  setRequestLocale(locale);
  const theme = resolvePreviewTheme(slug, found.preview.theme, locale);
  // Linkyo's label (with the photographers' credit on a portfolio) and dock: features/previews/preview-chrome.tsx.
  const chili = slug === "chilimassage";
  // The `[locale]` layout hints Plex; the name stands in the look's own Arabic face.
  if (locale === "ar" && !chili) preloadCreatorFaces(theme, { only: "display" });
  const chrome = await previewChrome({ preview: found.preview, page: found.page, slug, locale, theme, compact: chili });
  // A page that takes turns with clips (Sevag's) shows the clip its address names and names the next
  // one there once it has loaded, so a refresh brings the next clip (features/previews/rotation.ts).
  // Only such a page reads the address, so it alone is rendered per visit; every other preview stays
  // a prerendered page.
  const rotation = found.preview.motionRotation;
  const turn = rotation?.length ? rotationTurn(rotation, (await searchParams)[ROTATION_PARAM]) : null;
  // With bookings on, an example's own booking link leads to its example flow (plan B4 item 3); off, the page is as it was.
  const shown = bookingsEnabled ? withExampleFlowLink(found.page, slug, locale) : found.page;
  const page = turn ? withRotationClip(shown, turn.clip) : shown;
  // An application page (Laufbahn) offers its Lebenslauf and Anschreiben as PDFs under its own address
  // (features/documents): never indexed, never cached in a shared cache, no public address on paper.
  const documents = await documentsView(page, { base: `/${locale}/p/${slug}`, signposted: theme.layout.headings === "signpost", now, asOf: null, publicAddress: null });
  // "Media kit for brands" in the footer while the page's kit is on (ADR 0095); a concept (a real public figure)
  // never has a kit, so it never leads to one.
  const kit = found.preview.concept ? undefined : await kitFooterLink({ page, base: `/${locale}/p/${slug}`, locale });
  // An example in several languages (ADR 0124): the same switcher as a creator's page, between its /p addresses.
  const languages = found.preview.languages && found.preview.languages.length > 1 ? found.preview.languages : null;
  const languageLinks = languages
    ? {
        label: (await getTranslations({ locale, namespace: "creator.languages" }))("label"),
        items: languages.map((language) => ({ language, href: `/${language}/p/${slug}`, name: LANGUAGE_NAMES[language], ...(language === locale ? { current: "page" as const } : {}) })),
      }
    : undefined;
  return (
    <>
      {/* The bleed hero's label lies over the picture (labelInFlow), so its colour is the top's. */}
      <style>{rootBackground(page.profile, theme)}</style>
      {chrome.above}
      <PosterRenderer
        page={page}
        theme={theme}
        now={now}
        className={chili ? studio.page : undefined}
        sectionAnchorPrefix={chili ? studioPrefix : undefined}
        heroAfterTagline={chili ? <ChiliRating locale={page.profile.locale} /> : null}
        renderSection={chili ? renderChiliSection : undefined}
        renderLinkList={chili ? renderChiliList : undefined}
        overlay={chili ? <ChiliHeader page={page}>{chrome.overlay}</ChiliHeader> : chrome.overlay}
        showClipLinks={!chili}
        dock={chili ? undefined : chrome.dock}
        projectBase={`/${locale}/p/${slug}`}
        documents={documents}
        // The same real footer links as a creator's own page (audit item 44); no imprint until the handover.
        footerLinks={previewFooterLinks({ slug, preview: found.preview, locale, kit, languages: languageLinks })}
        // The verified look on a preview is an example until the team verifies the creator (audit item 46).
        verifiedExample={found.preview.verified !== true}
      />
      {/* On computers, a QR code of this page (ADR 0101), right after it, as on a creator's own page: its own /p address
          with no marker (examples are never counted). Chili uses the normal footer credit instead of a dock. */}
      {desktopQrShown(page.profile) ? (
        <DesktopQrBox
          url={exampleQrUrl(siteUrl().origin, page.profile.locale, slug)}
          config={found.preview.theme}
          theme={theme}
          locale={page.profile.locale}
          fit={desktopQrFit(theme.layout, { photo: hasImage(page.profile.hero ?? page.profile.avatar), project: false })}
          foot={chili ? "plain" : "dock"}
        />
      ) : null}
      {turn ? <RotationAddress next={turn.next.key} /> : null}
    </>
  );
}
