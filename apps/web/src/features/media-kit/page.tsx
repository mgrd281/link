import { isBlockActive, type BlockOf, type Page } from "@linkyo/blocks";
import type { KitMode } from "@linkyo/blocks/media-kit";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { themeStyle } from "@/features/creator/theme";
import { CreatorFooter, type CreatorFooterLinks } from "@/features/directions/shared/creator-footer";
import { creditShown } from "@/features/directions/shared/footer-links";
import { platformName } from "@/features/directions/shared/creator-kit";
import { Unblur } from "@/features/directions/shared/unblur";

import { KitAudience } from "./audience";
import { KitBar } from "./bar";
import { KitCollabs } from "./collabs";
import { KitContact } from "./contact";
import { KitCover } from "./cover";
import { enquiryHref } from "./enquiry";
import { kitDate } from "./format";
import { KitInvite } from "./invite";
import { KitOffer } from "./offer";
import { KitPlaceholder } from "./placeholder";
import { KitQuotes } from "./quotes";
import { KitReach } from "./reach";
import { KitSection } from "./section";
import { kitView, type KitSectionView, type KitView } from "./view";
import { KitWork } from "./work";

/** The kit's column: the creator column on phones and tablets, the wide canvas from layout.work (ADR 0093), the type area on paper. */
const KIT_COLUMN = "mx-auto w-full max-w-creator @work:box-content @work:max-w-work @work:px-creator-gutter print:max-w-none print:px-0";

/**
 * A creator's media kit (ADR 0095): one page for brands, in the creator's own look (their template, accent and
 * spot colour, their heading style), phone first, and a clean A4 PDF from the browser's own print.
 *
 * In reading order: the bar, the cover, the numbered sections (reach, audience, past collaborations, selected work,
 * testimonials, services; numbered over those shown), the "still to add" panel of a prepared kit, the contact panel,
 * the disclaimer and the page's footer. What each mode shows is decided once in `kitView`; this draws it. The kit
 * always uses the wide canvas from layout.work, whatever the page's own desktop layout (ADR 0093), as project pages
 * do. Print layout is `print:` classes only, never the container queries: the A4 type area is about 642 px.
 *
 * Everything is server HTML; script only adds Share, the e-mail's copy button and "Save as PDF". No entrance
 * motion: the kit is a document, readable and printable at first paint. Its views are never counted
 * (`data-uncounted`). In the dashboard's aside (`inDashboard`) the main landmark is a plain box, the sections
 * carry no ids, and no style is emitted.
 */
export function MediaKitPage({
  page,
  theme,
  mode,
  base,
  suffix,
  printAddress,
  updatedAt,
  overlay,
  dock,
  footerLinks,
  verifiedExample = false,
  paper,
  inDashboard = false,
  share = true,
  credit = true,
  now = new Date(),
}: {
  page: Page;
  theme: ResolvedCreatorTheme;
  mode: KitMode;
  /** Where the page lives ("/mila", "/en/p/mila"): the bar's way back and a project's page. */
  base: string;
  suffix?: string | undefined;
  /** The kit's address as paper prints it ("linkyo.app/mila/media-kit"), in the kicker and the running footer. */
  printAddress?: string | undefined;
  /** The page's last change, the kicker's date when the reach has none (real pages). */
  updatedAt?: string | undefined;
  /** Linkyo's own label on a prepared page, under the bar. */
  overlay?: ReactNode;
  dock?: ReactNode;
  footerLinks?: CreatorFooterLinks | undefined;
  /** The verified look is an example (a prepared page): said so. */
  verifiedExample?: boolean | undefined;
  /** The print sheet (`paperStyle`), emitted by a routed kit only. */
  paper?: string | undefined;
  inDashboard?: boolean | undefined;
  /** The bar's Share: off in the owner's full view in the dashboard (ADR 0095), whose address is not the kit's. */
  share?: boolean | undefined;
  /** "Made with Linkyo" (ADR 0121): the route's server decision; the dashboard's kit follows the owner's switch. */
  credit?: boolean | undefined;
  now?: Date | undefined;
}) {
  const t = useTranslations("mediaKit");
  const { profile } = page;
  const locale = profile.locale;
  const rtl = locale === "ar";
  const name = profile.displayName;
  const view = kitView(page, { mode, base, now, updatedAt, suffix });
  const enquiry = view.contact.email ? enquiryHref({ email: view.contact.email, subject: t("enquiry.subject", { name }), body: t("enquiry.body", { name }) }) : null;
  const headings = theme.layout.headings;
  const Main = inDashboard ? "div" : "main";
  const sections = view.sections.map((section) => (
    <KitSection key={section.key} sectionKey={section.key} number={section.number} title={t(section.title)} headings={headings} meta={sectionMeta(section, view, t, locale)} inDashboard={inDashboard}>
      {section.placeholder ? <KitPlaceholder title={t(section.placeholder)} /> : <SectionBody section={section} view={view} page={page} base={base} suffix={suffix} now={now} />}
    </KitSection>
  ));
  // The cover and the reach read as one opening: closer together than the sections that follow.
  const [first, ...rest] = view.sections[0]?.key === "reach" ? sections : [null, ...sections];

  return (
    <div
      data-media-kit
      data-uncounted
      lang={locale}
      dir={rtl ? "rtl" : "ltr"}
      style={themeStyle(theme)}
      className={cn(
        "@container relative isolate overflow-clip bg-creator-bg font-creator-body text-creator-fg [--color-focus:var(--creator-accent-text)]",
        inDashboard ? "min-h-full" : "min-h-dvh print:min-h-0",
      )}
    >
      {/* Tabbing never leaves the focused element under the bar (WCAG 2.4.11). */}
      {inDashboard ? null : <style>{"html{scroll-padding-top:var(--spacing-16)}"}</style>}
      {inDashboard || !paper ? null : <style>{paper}</style>}
      <Unblur />
      <KitBar profile={profile} base={base} enquiry={enquiry} inDashboard={inDashboard} share={share} />
      {/* Linkyo's own label on a prepared page, in the flow under the bar: it never covers the kit. */}
      {overlay ? <div className="flex justify-center px-creator-gutter pt-4 print:hidden">{overlay}</div> : null}
      <div className={KIT_COLUMN}>
        <Main
          {...(inDashboard ? {} : { id: "kit" })}
          className="grid grid-cols-1 gap-12 px-creator-gutter pt-8 pb-6 @prose:gap-16 @prose:px-0 @prose:pt-12 @work:gap-24 @work:pt-12 print:gap-5 print:p-0"
        >
          <div className="grid min-w-0 gap-12 @prose:gap-16 @work:gap-16 print:gap-5">
            <KitCover profile={profile} theme={theme} cover={view.cover} locale={locale} enquiry={enquiry} printAddress={printAddress} verifiedExample={verifiedExample} />
            {first}
          </div>
          {rest}
          <KitInvite items={view.invite} />
          <KitContact contact={view.contact} name={name} enquiry={enquiry} inDashboard={inDashboard} />
          <p dir="auto" className="text-caption text-balance text-center text-creator-fg-muted">
            {disclaimer(view, t, name, locale)}
          </p>
        </Main>
        {/* With a Linkyo bar at the bottom, the footer drops its own Linkyo credit (one is enough). */}
        <CreatorFooter className={cn("px-creator-gutter print:hidden", dock ? "pb-24" : undefined)} credit={creditShown({ credit, dock, preview: inDashboard, profile: page.profile })} links={footerLinks} />
      </div>
      {dock ? <div className="print:hidden">{dock}</div> : null}
    </div>
  );
}

type T = ReturnType<typeof useTranslations<"mediaKit">>;

/** A section's content, once it has some. */
function SectionBody({ section, view, page, base, suffix, now }: { section: KitSectionView; view: KitView; page: Page; base: string; suffix: string | undefined; now: Date }) {
  const locale = page.profile.locale;
  switch (section.key) {
    case "reach":
      return view.reach ? <KitReach reach={view.reach} locale={locale} /> : null;
    case "audience":
      return view.audience ? <KitAudience audience={view.audience} locale={locale} /> : null;
    case "collaborations":
      return <KitCollabs collabs={view.collabs} />;
    case "work":
      return <KitWork work={view.work} />;
    case "testimonials": {
      if (!view.quotes) return null;
      const projects = page.blocks.filter((block): block is BlockOf<"project"> => block.type === "project" && isBlockActive(block, now));
      return <KitQuotes block={view.quotes} ownerName={page.profile.displayName} projects={projects} base={base} suffix={suffix} />;
    }
    case "services":
      return view.offer ? <KitOffer offer={view.offer} locale={locale} /> : null;
  }
}

/** The line beside a section's title: where the figures come from and when. */
function sectionMeta(section: KitSectionView, view: KitView, t: T, locale: Page["profile"]["locale"]): string | null {
  if (section.placeholder) return null;
  if (section.key === "reach" && view.reach?.asOf) {
    const date = kitDate(view.reach.asOf, locale, "long");
    return date ? t("reach.note", { date }) : null;
  }
  if (section.key === "audience" && view.audience?.meta) {
    const { meta } = view.audience;
    const date = kitDate(meta.date, locale, "long");
    if (!date) return null;
    return meta.words === "audience.source" ? t("audience.source", { platform: platformName(meta.platform), date }) : t("audience.sourceDate", { date });
  }
  if (section.key === "services" && view.offer?.meta) return t(view.offer.meta);
  return null;
}

/** The kit's closing line: the creator's own figures, or a kit Linkyo prepared that its person has not reviewed. */
function disclaimer(view: KitView, t: T, name: string, locale: Page["profile"]["locale"]): string {
  const { disclaimer: words } = view;
  if (words.words === "disclaimerPrepared") {
    const date = kitDate(words.date, locale, "long");
    return date ? t("disclaimerPrepared", { name, date }) : t("disclaimerPreparedUndated", { name });
  }
  return t(words.words, { name });
}
