import { isKitOn } from "@linkyo/blocks/media-kit";
import { MEDIA_KIT_SEGMENT } from "@linkyo/blocks/rules";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { preloadArabicFace, preloadLinkyoFace } from "@/arabic-font-preload";
import { preloadCreatorFaces } from "@/creator-font-preload";
import { autoDark, schemeColor, schemeOf, schemeStyle } from "@/features/creator/auto-mode";
import { hasCreatorLegal } from "@/features/creator/creator-legal";
import { cardKey, creatorAlternates, creatorBase, languageLinks, loadCreatorView, OG_LOCALES, ogAlternateLocales, reportAddress } from "@/features/creator/page-language";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { MediaKitPage } from "@/features/media-kit/page";
import { paperStyle } from "@/features/media-kit/paper";
import { kitCardImage } from "@/features/share/og-meta";
import { shownKitAddress } from "@/features/custom-domains/page-address";
import { NOINDEX } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";

interface Props {
  params: Promise<{ username: string }>;
}

// As the page itself: rendered on the first visit, then served from the cache and refreshed at most once a minute
// (app/u/[username]/page.tsx). Switching the kit off drops the cached copy at once (features/creator/revalidate.ts).
export const revalidate = 60;
export function generateStaticParams(): { username: string }[] {
  return [];
}

/**
 * The page, while its kit is public: found, not paused, switched on (`public_page()` already left out a hidden one), in
 * the language its address asks for (ADR 0124).
 */
async function load(params: Props["params"]) {
  const { username } = await params;
  // Cached per request: the layout, the metadata, the viewport and the page read the database once.
  const view = await loadCreatorView(username);
  if (!view || view.found.paused || !isKitOn(view.found.page.profile)) return null;
  return view;
}

/** The kit's segment after the page's address. */
const KIT = `/${MEDIA_KIT_SEGMENT}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const view = await load(params);
  if (!view || view.moved) return { robots: NOINDEX };
  const { profile } = view.found.page;
  const t = await getTranslations({ locale: profile.locale, namespace: "mediaKit.meta" });
  const name = profile.displayName;
  const title = t("title", { name });
  const description = t("description", { name });
  // The kit's address in the language shown, with its other languages (ADR 0124), on the page's own domain while that is
  // its address (ADR 0125).
  const alternates = creatorAlternates(view, KIT);
  const url = alternates.canonical;
  const alternateLocale = ogAlternateLocales(view);
  // The kit's own card (./opengraph-image.tsx), named here with an alt of its own ("Mila Aurel's media kit").
  const images = [kitCardImage(`/u/${cardKey(view)}/media-kit/opengraph-image`, t("imageAlt", { name }))];
  return {
    metadataBase: siteUrl(),
    title,
    description,
    icons: { icon: "/favicon.svg" },
    alternates,
    openGraph: {
      title,
      description,
      type: "profile",
      siteName: "Linkyo",
      url,
      locale: OG_LOCALES[view.language] ?? "de_DE",
      ...(alternateLocale.length > 0 ? { alternateLocale } : {}),
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
    // Never indexed (ADR 0095): self-reported figures and rates about a person, and a page that would compete with
    // theirs for their name. Not the project pages' `index: true`.
    robots: NOINDEX,
    formatDetection: { telephone: false, email: false, address: false },
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const found = (await load(params))?.found;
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
  const view = await load(params);
  if (!view) {
    // "Not found" is Linkyo's own page, set in Linkyo's face; no other page here hints it (src/arabic-font-preload.ts).
    preloadLinkyoFace();
    notFound();
  }
  if (view.moved) redirect(`/${view.username}${KIT}`);
  const { found } = view;
  const { page, legal } = found;
  const { locale, username } = page.profile;
  setRequestLocale(locale);
  const theme = resolveCreatorTheme(found.theme, { rtlScript: locale === "ar" });
  preloadCreatorFaces(theme, { only: "display" });
  if (locale === "ar") preloadArabicFace();
  // On a screen in dark mode only: paper stays light (paper.ts).
  const dark = autoDark(found.theme, { rtlScript: locale === "ar" });
  const site = siteUrl().origin;
  const printAddress = shownKitAddress(username, found.domain);
  return (
    <>
      <style>{`html,body{background-color:${theme.palette.bg}}${schemeStyle(theme, dark)}`}</style>
      <MediaKitPage
        page={page}
        theme={theme}
        mode="public"
        base={creatorBase(view)}
        printAddress={printAddress}
        updatedAt={found.updatedAt}
        // "Made with Linkyo" as the server decided for the page (ADR 0121).
        credit={found.credit !== false}
        // The creator's imprint lives on their page; the report form names the kit's own address (DSA Art. 16).
        footerLinks={creatorFooterLinks({
          site,
          locale,
          address: reportAddress(view, KIT),
          imprint: hasCreatorLegal(legal) ? `${creatorBase(view)}#imprint` : undefined,
          from: username,
          // The kit in the page's other languages (ADR 0124).
          languages: await languageLinks(view, KIT),
        })}
        paper={paperStyle(found.theme, locale, printAddress)}
      />
    </>
  );
}
