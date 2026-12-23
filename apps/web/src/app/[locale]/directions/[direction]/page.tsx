import { isProjectsStyle, isTemplate, resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { openingScript, sampleOpening } from "@/features/bookings/opening";
import { SAMPLE_HOURS, withSampleBooking } from "@/features/bookings/sample-offer";
import { autoDark, schemeColor, schemeOf, schemeStyle } from "@/features/creator/auto-mode";
import { DirectionRenderer } from "@/features/directions/direction-renderer";
import { defaultTheme, loadSamplePage } from "@/features/directions/load";
import { browserThemeColor, rootBackground } from "@/features/directions/poster/browser-top";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { portfolioSample, portfolioSampleLong } from "@/features/directions/poster/sample";
import { longListsSample } from "@/features/directions/poster/sample-long-lists";
import { pictureClipSample } from "@/features/directions/poster/sample-picture-clip";
import { isCreatorPreset } from "@/features/directions/preset";
import { documentsView } from "@/features/documents/view";
import { rollShows } from "@/features/examples/rolling-dates";
import { APPLICATION_SLUGS, applicationSample, withLongValues, withoutContact, withPortrait } from "@/features/previews/application-sample";
import { DIRECTIONS, isDirection, isThemeMode } from "@/features/directions/registry";
import { LinkyoDock } from "@/features/directions/shared/dock";
import { DirectionToolbar } from "@/features/directions/toolbar";
import { routing } from "@/i18n/routing";
import { bookingsEnabled } from "@/lib/flags";

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => DIRECTIONS.map((direction) => ({ locale, direction })));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; direction: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const page = await loadSamplePage(locale);
  return { title: page.profile.displayName, description: page.profile.bio };
}

interface RouteProps {
  params: Promise<{ locale: string; direction: string }>;
  searchParams: Promise<{ preset?: string; mode?: string; template?: string; chrome?: string; page?: string; projects?: string }>;
}

/**
 * Page + resolved theme for a request. Any preset works with any direction and either mode; `?mode=auto` is the light one
 * with its dark twin for a screen in dark mode (features/creator/auto-mode.ts), the way to look at it in every design.
 * Poster also shows the portfolio sample (`?page=portfolio`; `portfolio-long` fills it with the
 * longest texts a page can hold), and takes the owner's choice of work layout (`?projects=`), so
 * every template, language and layout of a portfolio can be looked at. `?page=application` shows the
 * fictional applicant (features/previews/application-sample.ts), with Laufbahn's PDFs as his example
 * page offers them; `?page=application-no-contact` the same page without its contact block, so the
 * hero leads with "Anschreiben lesen" (the layout a page without contact lines has);
 * `?page=application-long` the same page with a 40-character e-mail address and a long fact, for the
 * reflow checks (withLongValues); `?page=application-portrait` with a drawn still beside About's facts.
 * `?page=long-lists` (Poster only) shows the sample with both blocks full: 100 dates over ten months and a
 * gallery of 50 photos (ADR 0096, features/directions/poster/sample-long-lists.ts), no account needed.
 * `?page=picture-clip` (Poster only) adds an image block with a moving picture after the tour (ADR 0024,
 * features/directions/poster/sample-picture-clip.ts), the only page that carries one. The music
 * sample's show dates, the long lists' too, roll forward by whole months (ADR 0097); the portfolio and application
 * samples hold no shows. `?page=booking` (any direction, only while bookings are switched on; 404 otherwise) shows the
 * music sample with a booking block and the derived "Termin buchen" from a fictional offer
 * (features/bookings/sample-offer.ts), and the line that says whether the studio is open right now (./opening.ts there).
 */
async function resolveRoute({ params, searchParams }: RouteProps) {
  const { locale, direction } = await params;
  if (!isDirection(direction)) notFound();
  const { preset, mode, template, chrome, page: sample, projects } = await searchParams;
  const portfolio = direction === "poster" && (sample === "portfolio" || sample === "portfolio-long");
  const application = direction === "poster" && ["application", "application-no-contact", "application-long", "application-portrait"].includes(sample ?? "");
  const language = locale === "ar" || locale === "en" ? locale : "de";
  const longLists = direction === "poster" && sample === "long-lists";
  const pictureClip = direction === "poster" && sample === "picture-clip";
  const booking = sample === "booking";
  if (booking && !bookingsEnabled) notFound();
  // One instant per render: the fictional dates roll to it by whole months (ADR 0097), the long-lists ones too (they
  // start on 2027-01-03 and would otherwise drain from 2027-01-04), and the renderer leaves out what ended by it.
  const now = new Date();
  const page = application
    ? sample === "application-no-contact"
      ? withoutContact(applicationSample(language))
      : sample === "application-long"
        ? withLongValues(applicationSample(language))
        : sample === "application-portrait"
          ? withPortrait(applicationSample(language))
          : applicationSample(language)
    : portfolio
      ? sample === "portfolio-long"
        ? portfolioSampleLong(locale)
        : portfolioSample(locale)
      : longLists
        ? rollShows(longListsSample(await loadSamplePage(locale, "poster", now), locale), now, "month")
        : pictureClip
          ? pictureClipSample(await loadSamplePage(locale, "poster", now), locale)
          : booking
            ? await withSampleBooking(await loadSamplePage(locale, direction, now), locale, now)
            : await loadSamplePage(locale, direction, now);
  const look = isTemplate(template) ? { template } : isCreatorPreset(preset) ? { preset } : defaultTheme(direction, page);
  const config: CreatorThemeConfig = portfolio && isProjectsStyle(projects) ? { ...look, projects } : look;
  const chosen: CreatorThemeConfig = isThemeMode(mode) || mode === "auto" ? { ...config, mode } : config;
  const theme = resolveCreatorTheme(chosen, { rtlScript: locale === "ar" });
  const dark = autoDark(chosen, { rtlScript: locale === "ar" });
  // Cards of the sample lead to the sample's project pages, in the same template and without the toolbar.
  const query = new URLSearchParams();
  if (chrome === "0") query.set("chrome", "0");
  if (isTemplate(template)) query.set("template", template);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  // The applicant's PDFs live at his example page's address (/<locale>/p/jonas-brandt/cv …).
  const documents = application ? { base: `/${language}/p/${APPLICATION_SLUGS[language]}` } : null;
  return { locale, direction, page, theme, dark, portfolio: portfolio ? { base: `/${locale}/directions/poster/work`, suffix } : null, documents, booking, now };
}

/**
 * Browser chrome (status bar, address bar, overscroll) takes the creator's page color, or on phones
 * and tablets the bleed hero's own (./browser-top.ts).
 */
export async function generateViewport(props: RouteProps): Promise<Viewport> {
  const { direction, page, theme, dark } = await resolveRoute(props);
  return { themeColor: direction === "poster" ? browserThemeColor(page.profile, theme, dark) : schemeColor(theme, dark), colorScheme: schemeOf(theme, dark) };
}

export default async function CreatorPageRoute(props: RouteProps) {
  const { locale, direction, page, theme, dark, portfolio, documents, booking, now } = await resolveRoute(props);
  setRequestLocale(locale);
  // Without the review toolbar (?chrome=0) the sample shows exactly what visitors get, Linkyo bar included.
  const bare = (await props.searchParams).chrome === "0";
  const t = await getTranslations("preview");
  // As on a creator's page (app/u/[username]/page.tsx), with the sample's weekly hours on the next fourteen days.
  const opening = booking ? await openingScript(sampleOpening(SAMPLE_HOURS, now), locale) : null;
  const dock = bare ? <LinkyoDock title={t("sampleDockTitle")} cta={t("sampleDockCta")} href="/signup" closeLabel={t("dockClose")} /> : undefined;

  return (
    <>
      {/* Safari 26 tints its toolbars from the page background, so the root must match the top of the creator page. */}
      <style>{direction === "poster" ? rootBackground(page.profile, theme, dark) : `html,body{background-color:${theme.palette.bg}}${schemeStyle(theme, dark)}`}</style>
      {portfolio ? (
        <PosterRenderer page={page} theme={theme} dock={dock} projectBase={portfolio.base} projectSuffix={portfolio.suffix} now={now} />
      ) : documents ? (
        <PosterRenderer
          page={page}
          theme={theme}
          dock={dock}
          now={now}
          documents={await documentsView(page, { base: documents.base, signposted: theme.layout.headings === "signpost", now, asOf: null, publicAddress: null })}
        />
      ) : (
        <DirectionRenderer direction={direction} page={page} theme={theme} dock={dock} now={now} />
      )}
      {opening ? <script data-opening-script="" dangerouslySetInnerHTML={{ __html: opening }} /> : null}
      <Suspense>
        <DirectionToolbar direction={direction} view="page" activeTemplate={theme.template} />
      </Suspense>
    </>
  );
}
