import { isKitOn } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { preloadArabicFace, preloadLinkyoFace } from "@/arabic-font-preload";
import { preloadCreatorFaces } from "@/creator-font-preload";
import { revokeLink } from "@/features/bookings/manage/revoke-link";
import { autoDark, schemeColor, schemeOf, schemeStyle } from "@/features/creator/auto-mode";
import { hasCreatorLegal } from "@/features/creator/creator-legal";
import { loadPublicPage } from "@/features/creator/public-page";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { MediaKitPage } from "@/features/media-kit/page";
import { paperStyle } from "@/features/media-kit/paper";
import { kitCardImage } from "@/features/share/og-meta";
import { kitAddress, kitUrl } from "@/lib/page-url";
import { NOINDEX } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string }>;
}

/** The page's language as Open Graph names it (language_TERRITORY). */
const OG_LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

// As the page itself: rendered on the first visit, then served from the cache and refreshed at most once a minute
// (app/u/[username]/page.tsx). Switching the kit off drops the cached copy at once (features/creator/revalidate.ts).
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

/** The page, while its kit is public: found, not paused, switched on (`public_page()` already left out a hidden one). */
async function load(params: Props["params"]) {
  const { username } = await params;
  // Cached per request: the layout, the metadata, the viewport and the page read the database once.
  const found = await loadPublicPage(username);
  if (!found || found.paused || !isKitOn(found.page.profile)) return null;
  return found;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load(params);
  if (!found) return { robots: NOINDEX };
  const { profile } = found.page;
  const t = await getTranslations({ locale: profile.locale, namespace: "mediaKit.meta" });
  const name = profile.displayName;
  const title = t("title", { name });
  const description = t("description", { name });
  const url = kitUrl(profile.username);
  // The kit's own card (./opengraph-image.tsx), named here with an alt of its own ("Mila Aurel's media kit").
  const images = [kitCardImage(`/u/${profile.username}/media-kit/opengraph-image`, t("imageAlt", { name }))];
  return {
    metadataBase: siteUrl(),
    title,
    description,
    icons: { icon: "/favicon.svg" },
    alternates: { canonical: url },
    openGraph: { title, description, type: "profile", siteName: "Linkyo", url, locale: OG_LOCALES[profile.locale] ?? "de_DE", images },
    twitter: { card: "summary_large_image", title, description, images },
    // Never indexed (ADR 0095): self-reported figures and rates about a person, and a page that would compete with
    // theirs for their name. Not the project pages' `index: true`.
    robots: NOINDEX,
    formatDetection: { telephone: false, email: false, address: false },
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const found = await load(params);
  const base: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
  if (!found) return base;
  const options = { rtlScript: found.page.profile.locale === "ar" };
  const theme = resolveCreatorTheme(found.theme, options);
  const dark = autoDark(found.theme, options);
  return { ...base, themeColor: schemeColor(theme, dark), colorScheme: schemeOf(theme, dark) };
}

/**
 * A creator's media kit at `/<username>/media-kit` (rewritten here by proxy.ts; ADR 0095): one page for brands, in the
 * page's look and language, while its owner has it switched on. Brands see it as it is (`public`: no placeholder, the
 * creator's own disclaimer). Off, never made, hidden by the team, or on a paused page: "not found", with the way to the
 * page. Nothing on it sets a cookie, loads from another origin or counts a view (`data-uncounted`).
 */
export default async function CreatorKitRoute({ params }: Props) {
  const found = await load(params);
  if (!found) {
    // "Not found" is Linkyo's own page, set in Linkyo's face; no other page here hints it (src/arabic-font-preload.ts).
    preloadLinkyoFace();
    notFound();
  }
  const { page, legal } = found;
  const { locale, username } = page.profile;
  setRequestLocale(locale);
  const theme = resolveCreatorTheme(found.theme, { rtlScript: locale === "ar" });
  preloadCreatorFaces(theme, { only: "display" });
  if (locale === "ar") preloadArabicFace();
  // On a screen in dark mode only: paper stays light (paper.ts).
  const dark = autoDark(found.theme, { rtlScript: locale === "ar" });
  const site = siteUrl().origin;
  const printAddress = kitAddress(username);
  const revoke = found.booking?.withdraw ? await revokeLink(locale, username, site) : undefined;
  return (
    <>
      <style>{`html,body{background-color:${theme.palette.bg}}${schemeStyle(theme, dark)}`}</style>
      <MediaKitPage
        page={page}
        theme={theme}
        mode="public"
        base={`/${username}`}
        printAddress={printAddress}
        updatedAt={found.updatedAt}
        // The creator's imprint lives on their page; the report form names the kit's own address (DSA Art. 16).
        footerLinks={creatorFooterLinks({ site, locale, address: kitUrl(username), imprint: hasCreatorLegal(legal) ? `/${username}#imprint` : undefined, from: username, revoke })}
        paper={paperStyle(found.theme, locale, printAddress)}
      />
    </>
  );
}
