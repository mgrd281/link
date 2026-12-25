import { hasImage, type Block, type BlockOf, type Page, type Profile } from "@linkyo/blocks";
import { bookingBarLink } from "@linkyo/blocks/booking";
import { blocksShownNow } from "@linkyo/blocks/events";
import { barLink, coverImage, coverMode, primaryAction } from "@linkyo/blocks/project";
import { FEATURED_PROJECTS } from "@linkyo/blocks/rules";
import type { CreatorButtonStyle } from "@linkyo/tokens";
import type { CreatorLayout, HeadingStyle, ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useId, type CSSProperties, type ReactNode } from "react";

import { themeStyle } from "@/features/creator/theme";
import { targetFacts, type DocumentsView } from "@/features/documents/offer";

import { CreatorFooter, type CreatorFooterLinks } from "../shared/creator-footer";
import { creditShown } from "../shared/footer-links";
import { MediaImage, mediaSizes } from "../shared/creator-kit";
import { BlockMotion } from "../shared/motion";
import { PrivacyNotice } from "../shared/privacy-notice";
import { Unblur } from "../shared/unblur";
import { externalProviders } from "../shared/providers";
import { ltrIslands } from "../shared/ltr-islands";
import {
  BrandGrid,
  DeskGallery,
  FeaturedCard,
  FeaturedRelease,
  LiveRow,
  NewsletterCard,
  type FanPage,
  ProductGrid,
  ProductRow,
  RowGroup,
  ShortsRail,
  TextLink,
  VideoFeature,
  VideoRail,
} from "./cards";
import { AppFeature, AppList, RepoCard } from "./apps";
import { BookingBlock } from "./booking";
import { EventTabs } from "./events";
import { canvasDesktop, deskRuns, deskSpan, isCanvasMedia, linkList, opensWithActions, profileLinks, type DeskRun } from "./desk";
import { phoneTop } from "./browser-top";
import { PosterBar, PosterHero } from "./hero";
import { JustifiedRows, ratioOf, WIDE_ROW } from "./justified";
import { HeroLinkPair, LinkList, listParts } from "./link-list";
// Laufbahn's body and the blocks it reads in its own way are server components (programme phase L, ADR 0069): only
// their islands (signposted-bar.tsx, client modules behind `next/dynamic`) reach the browser, with its pages only.
import { LaufbahnAbout, LaufbahnSkills, LaufbahnText, LaufbahnTimeline } from "./laufbahn";
import { isLetter } from "./laufbahn-content";
import { DossierHero, type HeadFacts } from "./laufbahn-hero";
import SignpostedBody from "./signposted";
import { ReadmeHero, StripHero, TitleBlockHero } from "./portfolio-heroes";
import { AboutSection, BrandNames, ContactBand, QuotesSection, TimelineSection, ToolsSection } from "./portfolio-sections";
import { ProjectPage } from "./project-page";
import { ProjectPlate, ProjectsGroup, ProjectStrip } from "./projects";
import { SectionAction } from "./section-action";
import { cardSales, featuredApp, groupSections, unsold, type PosterItem, type PosterSection as Section, type SectionAction as Action } from "./sections";
import { cardSurface, pageSide, pressable, railFrame, sectionTitle, type HeadingTag } from "./styles";

/** Leuchttisch's strip holds the first covers of the work: at most five, at least three when there are three. */
const STRIP_MAX = 5;
const STRIP_MIN = 3;

/**
 * The projects Leuchttisch's strip shows: the run's first projects with a picture, in a row (it stops at
 * the first without one), five at most. Of three or more, the count whose ratios come closest to a row
 * of the canvas (`WIDE_ROW`), so the strip stands as tall as the rows of work below it.
 */
export function stripProjects(run: readonly BlockOf<"project">[]): BlockOf<"project">[] {
  const leading: BlockOf<"project">[] = [];
  for (const project of run.slice(0, Math.min(STRIP_MAX, FEATURED_PROJECTS))) {
    if (coverMode(project) !== "picture") break;
    leading.push(project);
  }
  if (leading.length <= STRIP_MIN) return leading;
  const ratios = leading.map((project) => ratioOf(coverImage(project)));
  let best = STRIP_MIN;
  for (let count = STRIP_MIN; count <= leading.length; count += 1) {
    const sum = (n: number) => ratios.slice(0, n).reduce((total, ratio) => total + ratio, 0);
    if (Math.abs(sum(count) - WIDE_ROW) < Math.abs(sum(best) - WIDE_ROW)) best = count;
  }
  return leading.slice(0, best);
}

/**
 * Direction D — "Poster": the creator as a headliner.
 * A template chooses the look (colors, fonts, hero treatment, section titles, backdrop, motion); the
 * layout stays the same: a hero that fades away on scroll, then titled sections of flat cards — media
 * rows that turn into two-row rails when long, month tabs for dates, a two-up shop, partner tiles,
 * video rails, photos in a rail (or a two-column grid for portfolios). A portfolio adds runs of
 * projects and its own sections; with `openProject` the renderer shows that project's page instead.
 *
 * Templates with the wide canvas (`layout.canvas`) leave the narrow column from desktop widths on:
 * work, pictures, about, quotes, clients and the contact band take the whole canvas; everything
 * else is read in a column beside its section title. Phones and every other template are unchanged.
 *
 * Signposted templates (Laufbahn, `layout.headings` "signpost") frame every titled section under a
 * hairline and add the page's contents (`./laufbahn`: the app bar's sheet on phones, an index beside
 * the sections on wider screens); their page runs edge to edge below the wide canvas, so the bleed
 * hero's picture can.
 *
 * Block marks (the contract per-block counts rely on): everything a block shows sits inside an element
 * with `data-block="<the block's id>"`, so `closest("[data-block]")` names the block of a click. A block
 * of its own (or a run of one) gets a wrapper here (`display: contents` on the page, so nothing moves);
 * in a longer run of rows, videos, products, apps or projects each block's own element carries it; in
 * the hero the socials, the contact action (hero and bar), the live pill and the plate's project carry
 * theirs. Ids never change with the template, the language or the layout. Section titles (header
 * blocks) are not marked. block-marks.test.ts holds every sample and example page to this.
 */
export function PosterRenderer({
  className,
  sectionAnchorPrefix,
  heroAfterTagline,
  renderLinkList,
  renderSection,
  showClipLinks = true,
  page,
  theme,
  preview = false,
  overlay,
  dock,
  footerLinks,
  projectBase,
  projectSuffix = "",
  openProject,
  onOpenProject,
  documents = null,
  verifiedExample = false,
  credit = true,
  now: nowProp,
  fans = null,
}: {
  /** Optional styling and named destinations for a prepared canvas page with section navigation. */
  className?: string | undefined;
  sectionAnchorPrefix?: string | undefined;
  /** Prepared pages may show a source alongside the introduction without putting it in the profile. */
  heroAfterTagline?: ReactNode;
  /** Prepared pages may give a section's links a specialised layout. Other lists keep the standard rows. */
  renderLinkList?: ((section: string, links: readonly BlockOf<"link">[], locale: Profile["locale"]) => ReactNode) | undefined;
  /** Prepared layouts can replace the body of a section. Its heading, navigation and place on the page stay shared. */
  renderSection?: ((section: Section, locale: Profile["locale"]) => ReactNode) | undefined;
  /** A prepared gallery can use the section's own action once for all of its clips. */
  showClipLinks?: boolean;
  page: Page;
  theme: ResolvedCreatorTheme;
  preview?: boolean;
  /** Shown over the top of the hero (e.g. a "preview" label); scrolls away with it. */
  overlay?: ReactNode;
  /** A bar pinned to the bottom that slides in once the hero has scrolled away. */
  dock?: ReactNode;
  /** Public pages: where the footer's imprint, privacy and report links lead. */
  footerLinks?: CreatorFooterLinks | undefined;
  /** Where project pages live: "/<username>" on public pages, "/<locale>/p/<slug>" on examples. Absent in previews. */
  projectBase?: string | undefined;
  /** Appended to every project address (the sample route's "?chrome=0&template=…"). Default "". */
  projectSuffix?: string | undefined;
  /** Show this project's page instead of the portfolio (dashboard preview, AI draft phone). */
  openProject?: { id: string; onBack: () => void } | undefined;
  /** Previews without a router: a tap on a card that has a project page. */
  onOpenProject?: ((id: string) => void) | undefined;
  /** Signposted templates (Laufbahn): the CV and cover letter the page offers as PDFs (features/documents/view.ts). */
  documents?: DocumentsView | null | undefined;
  /**
   * A prepared preview shows the verified look as an example (ADR 0094, audit item 46): the mark is
   * named "Verified mark (example)", not "Verified creator", until the team verifies the creator.
   */
  verifiedExample?: boolean | undefined;
  /**
   * "Made with Linkyo" in the footer (ADR 0121). Public pages pass the server's decision (`PublicPage.credit`: false
   * only while the owner has Pro and switched it off); everywhere else it stays. A preview follows the owner's own
   * switch instead (`visibility.credit`), so the dashboard shows the page as its Pro owner set it.
   */
  credit?: boolean | undefined;
  /**
   * The instant the page is drawn for (ADR 0097): a route passes the one it gave its loader, so the sample's rolled
   * dates and the trimming agree. Default: the current time.
   */
  now?: Date | undefined;
  /**
   * The fan list takes sign-ups on this page (ADR 0122; only `/u/<username>` passes it): its sign-up blocks' forms
   * are real. Absent, every sign-up form is a sample that sends nothing.
   */
  fans?: FanPage | null | undefined;
}) {
  const { profile } = page;
  const now = nowProp ?? new Date();
  // What a visitor sees now: switched-on blocks inside their schedule, shows that have not ended, and no section
  // title left over a section whose shows all ended (@linkyo/blocks/events). Idempotent, so a page already trimmed
  // on its way here (filterPublic) comes out the same.
  const blocks = blocksShownNow(page.blocks, now);
  // A project opened in place: its page stands where the portfolio stood, with the way back as a button.
  const opened = openProject ? blocks.find((block): block is BlockOf<"project"> => block.type === "project" && block.id === openProject.id) : undefined;
  if (openProject && opened) {
    return (
      <ProjectPage
        page={page}
        theme={theme}
        project={opened}
        base={projectBase}
        suffix={projectSuffix}
        onBack={openProject.onBack}
        onOpenProject={onOpenProject}
        footerLinks={footerLinks}
        preview={preview}
        overlay={overlay}
        dock={dock}
        credit={credit}
      />
    );
  }
  const socials = blocks.find((block): block is BlockOf<"socials"> => block.type === "socials");
  // Live now beats a planned live; either one gets a pill in the hero.
  const lives = blocks.filter((block): block is BlockOf<"live"> => block.type === "live");
  const live = lives.find((block) => block.isLive) ?? lives.find((block) => block.startsAt !== undefined);
  // One app on the page shows the official store badges; the trademarks are credited in the footer.
  const featured = featuredApp(blocks);
  // A highlighted card that leads where a product on the page leads sells it (ADR 0094, audit item 8): the card shows
  // the product's title and price, and the product is not drawn again as a tile.
  const sales = cardSales(blocks);
  const grouped = groupSections(unsold(blocks, sales), featured);
  const isRtl = profile.locale === "ar";
  const photo = profile.hero ?? profile.avatar;
  const surface = cardSurface[theme.buttonStyle];
  // One button leads: on pages whose buttons are filled with the accent, the other links turn soft
  // as soon as one is highlighted, so the primary action keeps the color to itself.
  const linkStyle: CreatorButtonStyle = theme.buttonStyle === "filled" && blocks.some((block) => block.type === "link" && block.highlight) ? "soft" : theme.buttonStyle;
  const Main = preview ? "div" : "main";
  // Pages with embedded players get a privacy notice in the creator's colors (not inside the dashboard preview).
  const providers = preview ? [] : externalProviders(blocks);
  const { layout } = theme;
  // The blurred portrait behind the column suits photo-led heroes; the others bring their own backdrop,
  // and the portfolio heroes and the bleed hero stand on the plain page. A canvas page has none at any width
  // (ADR 0094, audit item 31; below).
  const ambient =
    hasImage(photo) &&
    layout.backdrop === "none" &&
    layout.hero !== "halo" &&
    layout.hero !== "inset" &&
    layout.hero !== "frame" &&
    layout.hero !== "plate" &&
    layout.hero !== "statement" &&
    layout.hero !== "bleed" &&
    layout.hero !== "strip" &&
    layout.hero !== "titleblock" &&
    layout.hero !== "readme";
  // The wide canvas (layout.work), or the full one (Leuchttisch): pictures run to layout.wall, text
  // keeps the creator column. Both leave the narrow column from layout.work on.
  const wide = layout.canvas === "wide";
  const full = layout.canvas === "full";
  const canvas = wide || full;
  // Below layout.work the portfolio templates breathe more between sections than the column does.
  // Folio keeps the column's rhythm there: it came onto the wide canvas later (C-06), and its phone
  // layout stays as it was.
  const airy = canvas && theme.template !== "folio";
  // The page's one primary action comes from its contact block and from nowhere else.
  const primary = primaryAction(blocks, now);
  const contact = primary ? blocks.find((block): block is BlockOf<"contact"> => block.type === "contact") : undefined;
  // What the compact bar offers once the hero has gone (ADR 0094, audit item 21): the link the profile names
  // (`barAction`), else the contact block's action. Chosen, never guessed. The derived "Termin buchen" (ADR 0110 §7)
  // is among the blocks when the hero had room for it, else it rides on the page for the bar alone.
  const barAction = barLink(blocks, profile.barAction, now) ?? bookingBarLink(page);
  // What the portfolio's blocks need to know about their page.
  const runs = grouped.flatMap((section) => section.items).filter((item) => item.kind === "projects");
  // The plate hero (Werkbogen) and the title block (Grundriss) open with the first project of the first
  // run (when the owner set no hero picture of their own): its picture, else its figure or title set
  // large (P-08). Leuchttisch's strip opens with the run's first covers. The run below then starts after them.
  const firstRun = runs[0];
  const first = firstRun?.blocks[0];
  const ownHero = hasImage(profile.hero);
  const lead = (layout.hero === "plate" || layout.hero === "titleblock") && !ownHero && first ? first : undefined;
  const strip = layout.hero === "strip" && firstRun ? stripProjects(firstRun.blocks) : [];
  const taken = lead ? 1 : strip.length;
  // A run the hero showed whole has nothing left to show; neither has a section that only held that run.
  const sections =
    firstRun && taken > 0 && firstRun.blocks.length <= taken
      ? grouped.flatMap((section): Section[] => {
          if (!section.items.includes(firstRun)) return [section];
          const items = section.items.filter((item) => item !== firstRun);
          return items.length > 0 ? [{ ...section, items }] : [];
        })
      : grouped;
  // Signposted templates (Laufbahn) list the titled sections as the page's contents (`./signposted.tsx`).
  const signposted = layout.headings === "signpost";
  // The canvas desktop layout (ADR 0093): from layout.work the portfolio's division of the wide canvas,
  // the profile's words beside a large photo with the page's opening links under them, then every
  // section across the canvas. Every class it adds is gated on `desk` and on layout.work. Only with a
  // photo (the hero is tuned for one).
  const desk = !signposted && canvasDesktop(layout) && hasImage(photo);
  // A hero that opens with the page's actions (ADR 0094, audit item 1): on the portrait, mono and duotone heroes
  // with a photo, the page's opening links (and its contact action) stand under the profile's words, before the
  // profiles and the numbers, at every width. Such a hero stands inside <main>, as a canvas page's does, so a
  // landmark jump never skips its links. Every other hero keeps its own order.
  const actsInHero = !signposted && opensWithActions(layout) && hasImage(photo);
  const lifted = actsInHero ? profileLinks(sections) : undefined;
  const opening = actsInHero && (lifted !== undefined || contact !== undefined);
  const inMain = desk || opening;
  const body = lifted ? sections.slice(1) : sections;
  // The full canvas gives its width to pictures only: a section of work or pictures runs across it, every
  // other section keeps its words in the creator column beside its title. Inside a section of work,
  // everything but the work and the pictures keeps the creator column too (an intro, links, a quote).
  // A canvas page does the same with its media (`deskSpan`).
  const spanOf = (section: Section): Section["span"] => (full ? (section.items.some(isPictureItem) ? "wide" : "text") : desk ? deskSpan(section) : section.span);
  const inColumn = (section: Section, item: PosterItem) =>
    spanOf(section) === "wide" && ((full && !isPictureItem(item)) || (desk && !isCanvasMedia(item)));
  // A section's items in runs: each item on its own, except that a canvas page (`desk`) keeps consecutive items of
  // the creator column together, so they share one column (and its rhythm) under the canvas's media, and sets what
  // follows a moving picture beside it (`deskRuns`).
  const columnRuns = (section: Section): DeskRun[] =>
    desk ? deskRuns(section.items, (item) => inColumn(section, item)) : section.items.map((item) => ({ column: inColumn(section, item), items: [item] }));
  // Numbered titles count the titled sections: 01, 02 …
  const titled = sections.filter((section) => section.title !== null);
  // Their cover letter: the bleed hero's first action may lead to it, and its text reads as a letter.
  const letter = signposted ? letterOf(sections, profile.locale) : undefined;
  // The position applied for (and the employer): the head shows them, About no longer repeats them.
  const head: HeadFacts = signposted ? targetFacts({ ...page, blocks }) : { target: null, employer: null };
  const projects = blocks.filter((block): block is BlockOf<"project"> => block.type === "project");
  // A canvas page's rows of shorts whose section shows no products (`ShortsRail`): with nothing to align with, three
  // own clips share the canvas in thirds (Chili Massage's prices) where the products' four columns would leave the
  // row's last column empty; beside products (Elijah's shop) they keep the four.
  const apart = desk
    ? new Set(
        sections.flatMap((section) =>
          section.items.some((item) => item.kind === "products") ? [] : section.items.flatMap((item) => (item.kind === "block" && item.block.type === "shorts" ? [item.block.id] : [])),
        ),
      )
    : undefined;
  const portfolio: PortfolioContext = {
    theme,
    showClipLinks,
    locale: profile.locale,
    ownerName: profile.displayName,
    projects,
    quotes: blocks.filter((block): block is BlockOf<"quotes"> => block.type === "quotes"),
    runs,
    firstRun,
    taken,
    base: projectBase,
    suffix: projectSuffix,
    onOpen: onOpenProject,
    now,
    fans,
    sales,
    wide: wide || desk,
    ...(desk ? { desk: true } : {}),
    ...(apart && apart.size > 0 ? { apart } : {}),
    ...(signposted ? { documents, head, paper: theme.palette.mode === "light" ? ("light" as const) : ("dark" as const) } : {}),
  };
  // One titled section (or an untitled run) as the page shows it; the same element on every page. The opening
  // links a hero sets under the profile's words keep the column's section (`spread` false).
  // The list look of a section's links (`layout.links` "list", a page key like `desktop`): consecutive plain links stand
  // as one list (./link-list.tsx). Every page without the key takes the tiles path below, whose markup is unchanged.
  const listLook = layout.links === "list";
  const listSection = (section: Section): ReactNode => {
    const prepared = renderSection?.(section, profile.locale);
    if (prepared !== null && prepared !== undefined) return prepared;
    const view = (item: PosterItem) => (
      <PosterItemView
        key={itemKey(item)}
        item={item}
        linkStyle={linkStyle}
        surface={surface}
        label={section.title ?? profile.displayName}
        nested={section.title !== null}
        gallery={layout.gallery}
        featured={featured}
        portfolio={portfolio}
        preview={preview}
      />
    );
    // From layout.work in the creator column (an item, or a list of one column), as the tiles' column runs stand.
    const narrow = (key: string, node: ReactNode) => (
      <div key={key} data-column-item className="min-w-0 @work:max-w-creator">
        {node}
      </div>
    );
    // Items in order with consecutive links as one list; `column` says what keeps the creator column, `columns` how
    // many columns the lists take from layout.work.
    const parts = (items: readonly PosterItem[], column: (item: PosterItem | null) => boolean, columns: 1 | 2 = 1): ReactNode[] =>
      listParts(items).map((part) => {
        if (part.kind === "item") return column(part.item) ? narrow(itemKey(part.item), view(part.item)) : view(part.item);
        const key = `list-${part.links[0]?.id ?? ""}`;
        const preparedList = renderLinkList?.(section.id, part.links, profile.locale);
        if (preparedList !== null && preparedList !== undefined) return preparedList;
        const list = <LinkList key={key} links={part.links} desk={desk} columns={columns} preview={preview} />;
        return columns === 1 && column(null) ? narrow(key, list) : list;
      });
    // A section beside its title on a canvas page: the list takes the eight columns, the other items the creator column.
    if (desk && spanOf(section) !== "wide") return parts(section.items, (item) => item !== null);
    // Phones, and every page without the canvas desktop layout: one column, the wide canvas's column items in the column.
    if (!desk) return parts(section.items, (item) => spanOf(section) === "wide" && (item === null || inColumn(section, item)));
    // Across the canvas (`deskRuns`): a moving picture with its line in the first five columns and the list beside it in
    // the other seven; a run of the creator column after the canvas's media with its list in two columns across it.
    const runs = deskRuns(section.items, (item) => inColumn(section, item));
    return runs.flatMap((run, index): ReactNode[] => {
      const [first] = run.items;
      if (!first) return [];
      if (run.lead !== undefined) {
        return [
          <div key={itemKey(first)} data-film-feature className="grid min-w-0 gap-3 @work:grid-cols-12 @work:items-start @work:gap-x-6">
            <div className="grid min-w-0 gap-3 @work:col-span-5">{run.items.slice(0, run.lead).map(view)}</div>
            <div className="grid min-w-0 gap-3 @work:col-span-7">{parts(run.items.slice(run.lead), () => false)}</div>
          </div>,
        ];
      }
      if (!run.column) return run.items.map(view);
      const afterMedia = index > 0 && runs[index - 1]?.column === false;
      return [
        <div key={itemKey(first)} data-column-item className="grid min-w-0 gap-3">
          {parts(run.items, (item) => item !== null || !afterMedia, afterMedia ? 2 : 1)}
        </div>,
      ];
    });
  };
  const sectionView = (section: Section, spread: boolean = canvas || desk) => (
    <PosterSection
      key={section.id}
      title={section.title}
      headings={layout.headings}
      number={titled.indexOf(section) + 1}
      // A section with the booking block stands still (ADR 0110 §7: it rises without poster-reveal's fade).
      reveal={layout.motion === "reveal" && !section.items.some(holdsBooking)}
      // The dashboard's preview finds the block being edited by these ids (a section by its title block).
      blockIds={preview && section.title !== null ? section.id : undefined}
      ai={isAiBlock(blocks.find((block) => block.id === section.id))}
      wide={spread}
      airy={airy}
      ruled={desk && spread}
      span={spanOf(section)}
      action={section.action}
      actionAfterFirst={Boolean(renderLinkList && listLook && section.items[0]?.kind === "block" && section.items[0].block.type === "link")}
      sectionId={section.id}
      anchor={sectionAnchorPrefix && section.title ? sectionAnchorPrefix + section.id : undefined}
      // A section of work says how many projects it holds, the hero plate's project included.
      projects={section.items.reduce((count, item) => (item.kind === "projects" ? count + item.blocks.length : count), 0)}
      {...(listLook && desk && spanOf(section) !== "wide" ? { free: true } : {})}
    >
      {listLook ? listSection(section) : columnRuns(section).flatMap((run) => {
        const views = run.items.map((item) => (
          <PosterItemView
            key={itemKey(item)}
            item={item}
            linkStyle={linkStyle}
            surface={surface}
            label={section.title ?? profile.displayName}
            nested={section.title !== null}
            gallery={layout.gallery}
            featured={featured}
            portfolio={portfolio}
            preview={preview}
          />
        ));
        const [first] = run.items;
        // A moving picture on a canvas page (`deskRuns`): from layout.work the film and its line in the canvas's first
        // five columns, what follows it (a price list, a note) beside them in the other seven, both from the top.
        // Phones and tablets keep one column in the same order.
        if (run.lead !== undefined && first) {
          return (
            <div key={itemKey(first)} data-film-feature className="grid min-w-0 gap-3 @work:grid-cols-12 @work:items-start @work:gap-x-6">
              <div className="grid min-w-0 gap-3 @work:col-span-5">{views.slice(0, run.lead)}</div>
              <div className="grid min-w-0 gap-3 @work:col-span-7">{views.slice(run.lead)}</div>
            </div>
          );
        }
        // One flat list of children (flatMap), so a page without a run keeps the tree, and every id in it, as it was.
        if (!run.column || !first) return views;
        // A long list of links in such a run (four or more in a row, like a price list) takes the canvas's width in
        // two columns, where the creator column would leave its far half empty; the run's other items keep the
        // column. Phones and tablets keep one column: every class is from layout.work on.
        const list = linkList(run.items);
        if (list) {
          return (
            <div key={itemKey(first)} data-column-item className="grid min-w-0 gap-3">
              {list.before.length > 0 ? <div className="grid min-w-0 gap-3 @work:max-w-creator">{views.slice(0, list.before.length)}</div> : null}
              <div className="grid min-w-0 gap-3 @work:grid-cols-2 @work:gap-x-6">{views.slice(list.before.length, list.before.length + list.links.length)}</div>
              {list.after.length > 0 ? <div className="grid min-w-0 gap-3 @work:max-w-creator">{views.slice(list.before.length + list.links.length)}</div> : null}
            </div>
          );
        }
        // A canvas page keeps a run of words and links in the creator column together, at the column's own rhythm
        // (12 px), where the canvas's media stand 32 px apart: a price list under a row of clips reads as one list.
        return run.items.length > 1 ? (
          <div key={itemKey(first)} data-column-item className="grid min-w-0 gap-3 @work:max-w-creator">
            {views}
          </div>
        ) : (
          <div key={itemKey(first)} data-column-item className="min-w-0 @work:max-w-creator">
            {views[0]}
          </div>
        );
      })}
    </PosterSection>
  );

  // The hero's own props, the same for every treatment. A hero that opens with the page's links does not offer the
  // contact action's button as well when one of those links already leads there as the page's loud action (a page
  // that opens with its booking shows it once): in the list look, or as the highlighted link. The availability line
  // and the CV stay; the closing band and the compact bar still offer the action.
  const echoed =
    primary !== null &&
    lifted?.items.some((item) => item.kind === "block" && item.block.type === "link" && item.block.url === primary.url && (listLook || item.block.highlight)) === true;
  const heroProps = { profile, socials, live, theme, preview, contact, primary, now, ...(echoed ? { echoed } : {}), ...(verifiedExample ? { verifiedExample } : {}) };
  const quotes = portfolio.quotes;
  const banner = overlay !== undefined && overlay !== null;
  // The bleed hero comes with Laufbahn's body (its first action needs the page's contents); every other
  // treatment is drawn here.
  const hero =
    layout.hero === "bleed" ? (
      signposted ? null : (
        <DossierHero
          profile={profile}
          socials={socials}
          live={live}
          theme={theme}
          preview={preview}
          contact={contact}
          primary={primary}
          now={now}
          lead={undefined}
          banner={banner}
          verifiedExample={verifiedExample}
        />
      )
    ) : layout.hero === "strip" ? (
      <StripHero
        {...heroProps}
        strip={
          strip.length > 0 && firstRun ? (
            <ProjectStrip projects={strip} total={firstRun.blocks.length} quotes={quotes} base={projectBase} suffix={projectSuffix} onOpen={onOpenProject} priority={!preview} />
          ) : undefined
        }
      />
    ) : layout.hero === "titleblock" ? (
      <TitleBlockHero
        {...heroProps}
        plate={
          lead && firstRun ? (
            <ProjectPlate
              project={lead}
              total={firstRun.blocks.length}
              theme={theme}
              locale={profile.locale}
              quotes={quotes}
              base={projectBase}
              suffix={projectSuffix}
              onOpen={onOpenProject}
              priority={!preview}
              drawing
            />
          ) : undefined
        }
      />
    ) : layout.hero === "readme" ? (
      <ReadmeHero
        {...heroProps}
        tools={blocks.find((block): block is BlockOf<"tools"> => block.type === "tools")}
        repos={projects.flatMap((project) => (project.source ? [`${project.source.owner}/${project.source.repo}`] : []))}
      />
    ) : (
      <PosterHero
        {...heroProps}
        afterTagline={heroAfterTagline}
        {...(desk ? { desk: true } : {})}
        {...(opening ? { opening, links: lifted ? (listLook ? <HeroLinkPair section={lifted} linkStyle={linkStyle} preview={preview} /> : sectionView(lifted, false)) : undefined } : {})}
        {...(banner ? { banner } : {})}
        plate={
          lead && firstRun ? (
            <ProjectPlate
              project={lead}
              total={firstRun.blocks.length}
              theme={theme}
              locale={profile.locale}
              quotes={quotes}
              base={projectBase}
              suffix={projectSuffix}
              onOpen={onOpenProject}
              priority={!preview}
            />
          ) : undefined
        }
      />
    );
  const itemProps = { linkStyle, surface, gallery: layout.gallery, featured, preview };
  // With a Linkyo bar at the bottom, the footer drops its own Linkyo credit (one is enough); so does a Pro page whose
  // owner switched it off (ADR 0121). On a signposted page with a contact block it closes the ink Kontakt band, in the
  // band's tone.
  const footer = (
    <CreatorFooter
      className={cn("px-creator-gutter", dock ? "pb-24" : undefined)}
      credit={creditShown({ credit, dock, preview, profile })}
      privacy={providers.length > 0}
      trademarks={featured !== undefined}
      links={footerLinks}
      {...(signposted && contact ? { tone: "inverse" as const } : {})}
    />
  );

  return (
    <div
      lang={profile.locale}
      dir={isRtl ? "rtl" : "ltr"}
      style={themeStyle(theme)}
      data-desktop={desk ? "canvas" : undefined}
      // The focus ring takes the page's accent text colour (AA on the page's own background, also on
      // dark templates); Linkyo's own chrome inside (`data-theme`) keeps its ring.
      className={cn("poster-scope @container relative isolate overflow-clip bg-creator-bg font-creator-body text-creator-fg [--color-focus:var(--creator-accent-text)]", preview ? "min-h-full" : "min-h-dvh", className)}
    >
      {/* One slot for the glow and the compact bar, so the parts after them keep their places in React's tree (and
          their ids): a template without the bar (Laufbahn) renders as it did. */}
      <>
        {/* Wide screens: the portrait becomes a soft ambient glow behind the column. Decorative. */}
        {ambient && !desk ? (
          // A canvas page never has the glow (ADR 0094, audit item 31): on tablets it read as a grey halo, a shadow
          // on a page that has none, and from layout.work the photo itself stands beside the words. The glow is
          // blurred far beyond any detail, so it asks for the smallest picture (`mediaSizes.ambient`).
          <div aria-hidden className="absolute inset-x-0 top-0 hidden h-dvh overflow-hidden opacity-secondary @prose:block">
            <MediaImage src={photo.src} focal={photo.focal} alt="" sizes={mediaSizes.ambient} className={cn("scale-lift blur-ambient", layout.hero === "mono" && "grayscale")} />
            <div className="absolute inset-0 bg-linear-to-b from-transparent to-creator-bg" />
          </div>
        ) : null}
        {/* The compact bar, across the window (ADR 0094, audit item 21): out of the column, so its hairline runs from
            edge to edge; its row keeps to the page's column. Laufbahn draws its own (SignpostedBody). */}
        {signposted ? null : (
          <PosterBar profile={profile} link={barAction} primary={primary} primaryBlock={contact?.id} wide={canvas || desk} page={!preview} top={phoneTop(profile, theme)} />
        )}
      </>
      {/* Aura: the page's colors drift slowly along the page, behind frosted cards. Decorative. */}
      {layout.backdrop === "aurora" ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <span className="poster-glow poster-glow-1" />
          <span className="poster-glow poster-glow-2" />
          <span className="poster-glow poster-glow-3" />
        </div>
      ) : null}
      {/* Signal: a fine grid that fades out down the first screen. Decorative. */}
      {layout.backdrop === "grid" ? <div aria-hidden className="poster-grid pointer-events-none absolute inset-x-0 top-0 h-dvh mask-b-from-20% mask-b-to-100%" /> : null}
      {/* Grundriss: hairline column guides behind the canvas's twelve columns, like a drawing's grid.
          Only on the canvas (never on phones) and never when the visitor asks for more contrast. Decorative. */}
      {layout.backdrop === "columns" ? (
        <div aria-hidden data-column-guides className="pointer-events-none absolute inset-0 hidden @work:block">
          {/* A hairline where each column starts, and one where the last ends, faint enough to read through. */}
          <div className="mx-auto grid h-full max-w-work box-content grid-cols-12 gap-x-6 px-creator-gutter opacity-secondary contrast-more:hidden">
            {Array.from({ length: 12 }, (_, index) => (
              <span key={index} className="border-s border-creator-line last:border-e" />
            ))}
          </div>
        </div>
      ) : null}

      {/* The wide canvas: from desktop widths the column grows to layout.work, keeping a gutter beside it;
          the full canvas grows to layout.wall. Signposted pages run edge to edge below it (their hero's
          picture does; the words keep a column). */}
      <div
        className={
          signposted
            ? "relative"
            : cn(
                "relative mx-auto max-w-creator @prose:pt-10",
                wide && "@work:box-content @work:max-w-work @work:px-creator-gutter",
                full && "@work:box-content @work:max-w-wall @work:px-creator-gutter",
                desk && "@work:box-content @work:max-w-work @work:px-creator-gutter",
              )
        }
      >
        {overlay ? <div className="pointer-events-none absolute inset-x-0 top-2 layer-raised flex justify-center px-creator-gutter @prose:top-4 *:pointer-events-auto">{overlay}</div> : null}
        {signposted ? (
          <SignpostedBody
            profile={profile}
            primary={primary}
            contact={contact}
            sections={sections}
            items={Object.fromEntries(
              sections.map((section) => [
                section.id,
                section.items.map((item) => (
                  <PosterItemView
                    key={itemKey(item)}
                    item={item}
                    {...itemProps}
                    label={section.title ?? profile.displayName}
                    nested={section.title !== null}
                    portfolio={{ ...portfolio, section: { title: section.title, letter: letter?.block } }}
                  />
                )),
              ]),
            )}
            marks={Object.fromEntries(
              sections.map((section) => [section.id, { blockIds: preview && section.title !== null ? section.id : undefined, ai: isAiBlock(blocks.find((block) => block.id === section.id)) }]),
            )}
            letter={letter}
            documents={documents}
            head={head}
            footer={footer}
            heroProps={heroProps}
            hero={hero}
            banner={banner}
            preview={preview}
          />
        ) : (
          <>
            {/* A canvas page, and a hero that opens with actions, set the hero inside <main>. */}
            {inMain ? null : hero}
            {/* Marks the end of the hero: the Linkyo bar slides in once this has scrolled up. */}
            {inMain ? null : <div data-poster-sentinel aria-hidden />}
          </>
        )}

        {/* A preview sits inside the dashboard, which already has the page's one <main>. */}
        {signposted ? null : inMain ? (
          // The hero inside <main> (ADR 0093, ADR 0094): the opening links stand in the hero, under the profile's
          // words; the sections follow with the column's pt-10 and gap-10. Canvas: from layout.work the hero is a grid
          // of twelve columns (rows: room, words, room) and the sections run across the canvas.
          <Main className="grid grid-cols-1">
            <div data-desk-hero={desk ? "" : undefined} className={desk ? "min-w-0 @work:grid @work:grid-cols-12 @work:grid-rows-[1fr_auto_1fr] @work:gap-x-6 @work:pt-20" : "min-w-0"}>
              {hero}
              {/* Marks the end of the hero: under the words and the photo from layout.work. */}
              <div data-poster-sentinel aria-hidden className={desk ? "@work:col-span-full @work:row-start-4" : undefined} />
            </div>
            {/* A page of only its opening links has no body: no empty space above the footer. */}
            {body.length > 0 ? (
              <div data-desk-body={desk ? "" : undefined} className={cn("grid min-w-0 grid-cols-1 gap-10 px-creator-gutter pt-10 @prose:px-0", desk && "@work:gap-24 @work:pt-24")}>
                {body.map((section) => sectionView(section))}
              </div>
            ) : null}
          </Main>
        ) : (
          <Main
            className={
              airy
                ? "grid grid-cols-1 gap-16 px-creator-gutter pt-12 @prose:gap-20 @prose:px-0 @work:gap-24 @work:pt-20"
                : cn("grid grid-cols-1 gap-10 px-creator-gutter pt-10 @prose:px-0", canvas && "@work:gap-24 @work:pt-20")
            }
          >
            {sections.map((section) => sectionView(section))}
          </Main>
        )}
        {/* Laufbahn draws its footer itself (inside its closing Kontakt band, on ink). */}
        {signposted ? null : footer}
        {dock}
        {/* Over everything, including the claim bar, until the visitor has decided. */}
        {providers.length > 0 ? <PrivacyNotice providers={providers} {...(desk ? { canvas: true } : {})} /> : null}
        <Unblur />
      </div>
    </div>
  );
}

const itemKey = (item: PosterItem): string => (item.kind === "block" ? item.block.id : `${item.kind}-${item.blocks[0]?.id ?? ""}`);

/** Work or pictures: what the full canvas (Leuchttisch) lets run across layout.wall. */
const isPictureItem = (item: PosterItem): boolean => item.kind === "projects" || (item.kind === "block" && item.block.type === "gallery");

/** Written by an AI draft, edited afterwards or not (machine-readable marking, AI Act Art. 50(2)). */
const isAiBlock = (block: Block | undefined): boolean => block?.origin === "ai" || block?.origin === "ai-edited";

/** `data-ai-generated` on an element that shows AI-written content; nothing otherwise. */
const aiMark = (ai: boolean) => (ai ? { "data-ai-generated": "true" } : {});

/**
 * A titled section (or an untitled run of blocks). Titles follow the template: numbered ("01" in the
 * accent, then the title in caps), ruled (the title, then a hairline to the end of the line), or
 * monospace ("//" in the accent). With motion "reveal" the section rises in as it scrolls into view.
 *
 * Portfolio titles: a small numbered caption under a hairline that crosses the section, with the
 * number of projects at the inline end (marker), or the display face set large after a small number
 * (headline). On the wide canvas a section is a grid: "wide" sections put their content under the
 * title on all twelve columns, "text" sections put the title in the first four and the content in
 * the reading column beside it. The split is a grid, so reading, tab and source order never change.
 */
function PosterSection({
  title,
  headings,
  number,
  reveal,
  blockIds,
  ai,
  wide,
  airy = wide,
  span,
  projects,
  ruled = false,
  actionAfterFirst = false,
  action,
  sectionId,
  anchor,
  free = false,
  children,
}: {
  title: string | null;
  headings: HeadingStyle;
  number: number;
  reveal: boolean;
  blockIds?: string | undefined;
  /** The title comes from an AI-written block. */
  ai: boolean;
  /** The template uses the wide (or the full) canvas. */
  wide: boolean;
  /** Below the canvas, more room between a title and its content (the portfolio templates; not Folio). */
  airy?: boolean | undefined;
  span: Section["span"];
  /** How many projects the section holds (0 for a section without work). */
  projects: number;
  /**
   * A canvas page (ADR 0093): from layout.work a titled section opens under a hairline across the
   * canvas, its title numbered (01, 02 …) like a portfolio's, and its items stand further apart.
   */
  ruled?: boolean | undefined;
  /** Place the mobile action directly after a prepared list that leads the section, before trailing media. */
  actionAfterFirst?: boolean;
  /** The section's one action (ADR 0094, audit item 25), from its header block (`sectionId`). */
  action?: Action | undefined;
  sectionId: string;
  anchor?: string | undefined;
  /** Beside its title, the content takes the eight columns and its items keep their own widths (the list look). */
  free?: boolean | undefined;
  children: ReactNode;
}) {
  const id = useId();
  const t = useTranslations("creator");
  if (wide) {
    const beside = span === "text";
    const heading = sectionTitle(headings);
    const marker = headings === "marker";
    const count = String(number).padStart(2, "0");
    const Box = title === null ? "div" : "section";
    // The section's one action (ADR 0094, audit item 25): from layout.work at the end of the title's row when the
    // section runs across the canvas under its title; under its content below layout.work, beside a title in its
    // first columns, and after a marker's count. One element per width, so only one is ever read or reached.
    const head = action !== undefined && title !== null && !beside && !marker ? action : undefined;
    const foot = action ? <SectionAction action={action} block={sectionId} place="foot" className={head ? "@work:hidden" : undefined} /> : null;
    return (
      <Box
        id={anchor}
        aria-labelledby={title === null ? undefined : id}
        data-block-ids={blockIds}
        className={cn(
          "grid min-w-0 grid-cols-1",
          airy ? "gap-4 @prose:gap-6" : "gap-3 @work:gap-6",
          beside && "@work:grid-cols-12 @work:gap-x-6",
          title !== null && marker && "border-t border-creator-line pt-3",
          // (Rule titles draw their own line after the title.)
          title !== null && ruled && !marker && headings !== "rule" && "@work:border-t @work:border-creator-line @work:pt-5",
          reveal && "poster-reveal",
        )}
      >
        {title === null ? null : marker ? (
          <div className={cn("flex min-w-0 items-baseline justify-between gap-4", beside && "@work:col-span-4 @work:self-start")}>
            <h2 id={id} className={heading.className} style={heading.style} {...aiMark(ai)}>
              <span aria-hidden className="text-creator-accent-text tabular-nums">
                {count}
              </span>
              <span dir="auto" className={cn(pageSide, "min-w-0 text-balance break-words")}>
                {title}
              </span>
            </h2>
            {projects > 0 ? <p className="shrink-0 text-small text-creator-fg-muted tabular-nums">{t("portfolio.projectCount", { count: projects })}</p> : null}
          </div>
        ) : (
          // Beside its content a title stands at the top of the section, not in the middle of a long list
          // (the numbered, rule and mono titles centre their own parts with items-center).
          <TitleRow action={head} block={sectionId}>
            <h2 id={id} className={cn(heading.className, beside && "@work:col-span-4 @work:self-start", head && "min-w-0 flex-1")} style={heading.style} {...aiMark(ai)}>
              {headings === "headline" || headings === "numbered" ? (
                // The number is a small figure in the body face, whatever the title's own face.
                <span aria-hidden className={cn("text-creator-accent-text tabular-nums", headings === "headline" && "font-creator-body text-small font-semibold tracking-normal")}>
                  {count}
                </span>
              ) : headings === "mono" ? (
                <span aria-hidden className="text-creator-accent-text">
                  {"//"}
                </span>
              ) : ruled ? (
                // Its number only from layout.work, in the title's line (phones keep the title alone).
                <span aria-hidden className="hidden font-medium text-creator-fg-muted tabular-nums @work:me-4 @work:inline">
                  {count}
                </span>
              ) : null}
              <span dir="auto" className={cn(pageSide, "min-w-0")}>
                {title}
              </span>
              {headings === "rule" ? <span aria-hidden className="h-px min-w-6 flex-1 bg-creator-line-strong" /> : null}
            </h2>
          </TitleRow>
        )}
        <div className={cn("grid min-w-0 grid-cols-1 gap-3", ruled && !beside && "@work:gap-8", beside && "@work:col-span-8 @work:col-start-5", beside && !free && "@work:max-w-creator")}>
          {/* With an action the content and its foot are siblings; without one the children stand alone, as they did
              (an extra sibling would shift the React ids of everything inside). */}
          {foot && actionAfterFirst && Array.isArray(children) ? (
            <>
              {children[0]}
              {foot}
              {children.slice(1)}
            </>
          ) : foot ? (
            <>
              {children}
              {foot}
            </>
          ) : (
            children
          )}
        </div>
      </Box>
    );
  }
  if (title === null)
    return (
      <div data-block-ids={blockIds} className={cn("grid min-w-0 grid-cols-1 gap-3", reveal && "poster-reveal")}>
        {children}
      </div>
    );
  const heading = sectionTitle(headings);
  return (
    <section aria-labelledby={id} data-block-ids={blockIds} className={cn("grid min-w-0 grid-cols-1 gap-3", reveal && "poster-reveal")}>
      <h2 id={id} className={heading.className} style={heading.style} {...aiMark(ai)}>
        {headings === "numbered" ? (
          <span aria-hidden className="text-creator-accent-text tabular-nums">
            {String(number).padStart(2, "0")}
          </span>
        ) : headings === "mono" ? (
          <span aria-hidden className="text-creator-accent-text">
            {"//"}
          </span>
        ) : null}
        <span dir="auto" className={cn(pageSide, "min-w-0")}>{title}</span>
        {headings === "rule" ? <span aria-hidden className="h-px min-w-6 flex-1 bg-creator-line-strong" /> : null}
      </h2>
      {action ? (
        <>
          {children}
          <SectionAction action={action} block={sectionId} place="foot" />
        </>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * A title with its section's action at the end of its row (ADR 0094, audit item 25): the two share a baseline, the
 * title takes the room and wraps before it. Without an action the title stands alone, as it always did.
 */
function TitleRow({ action, block, children }: { action: Action | undefined; block: string; children: ReactNode }) {
  if (!action) return children;
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-6">
      {children}
      <SectionAction action={action} block={block} place="head" />
    </div>
  );
}

/** What a portfolio's blocks need from their page: its projects and quotes, where project pages live, the canvas. */
interface PortfolioContext {
  showClipLinks: boolean;
  theme: ResolvedCreatorTheme;
  locale: Profile["locale"];
  ownerName: string;
  projects: BlockOf<"project">[];
  quotes: BlockOf<"quotes">[];
  /** The page's runs of projects, in page order. */
  runs: PosterItem[];
  /** The first run, and how many of its first projects the hero shows (the plate's one, the strip's few). */
  firstRun: PosterItem | undefined;
  taken: number;
  base: string | undefined;
  suffix: string;
  onOpen: ((id: string) => void) | undefined;
  now: Date;
  /** The fan list takes sign-ups on this page (ADR 0122). */
  fans: FanPage | null;
  /** What the page's highlighted cards sell, by card id (`cardSales`): those products are drawn in their card. */
  sales: ReadonlyMap<string, BlockOf<"product">>;
  /** The wide canvas: the portfolio's sections spread over it (the full canvas keeps them in the column). */
  wide: boolean;
  /** A canvas page (ADR 0093): runs of videos and products, shorts, the card, galleries and brands stand across the canvas from layout.work. */
  desk?: boolean;
  /** A canvas page: its rows of shorts (block ids) whose section shows no products (`ShortsRail`'s `apart`). */
  apart?: ReadonlySet<string>;
  /** Signposted templates: the section's title (a note's icon comes from it) and the page's cover letter block. */
  section?: { title: string | null; letter: string | undefined };
  /** Signposted templates: the documents the page offers, the head's facts (About leaves them out) and the letter's paper. */
  documents?: DocumentsView | null;
  head?: HeadFacts;
  paper?: "light" | "dark";
}

/** The page's cover letter (signposted templates): the first titled section whose text is a letter, and that text block. */
function letterOf(sections: readonly Section[], locale: Profile["locale"]): { section: string; block: string } | undefined {
  for (const section of sections) {
    for (const item of section.items) {
      if (section.title !== null && item.kind === "block" && item.block.type === "text" && isLetter(section.title, item.block.text, locale)) {
        return { section: section.id, block: item.block.id };
      }
    }
  }
  return undefined;
}

interface ItemProps {
  item: PosterItem;
  linkStyle: CreatorButtonStyle;
  surface: string;
  label: string;
  nested: boolean;
  gallery: CreatorLayout["gallery"];
  featured: string | undefined;
  portfolio: PortfolioContext;
}

/**
 * One item of a section. In the dashboard's preview it is wrapped in a box that names the blocks it
 * shows, so the preview can scroll to (and outline) the block being edited; the page itself renders
 * the item in a box that takes no room. An item of one block is named on that box (`data-block`, see
 * the block marks above; a longer run's blocks carry their own). AI-written content is marked
 * `data-ai-generated` there too.
 */
function PosterItemView({ preview, ...props }: ItemProps & { preview: boolean }) {
  const { item } = props;
  const blocks: readonly Block[] = item.kind === "block" ? [item.block] : item.blocks;
  // A card shows the product it sells (`cardSales`): the dashboard finds that product's block in the card.
  const sold = item.kind === "block" ? props.portfolio.sales.get(item.block.id) : undefined;
  // A grouped item (a run of rows, videos, products or apps) is marked when any of its blocks is.
  const ai = blocks.some(isAiBlock);
  // A block of its own, or a run of one (a single video or product is drawn without its run's list).
  const only = blocks.length === 1 ? blocks[0] : undefined;
  const mark = only ? { "data-block": only.id } : {};
  if (!preview) {
    return ai || only ? (
      <div className="contents" {...mark} {...aiMark(ai)}>
        <PosterItemBody {...props} preview={false} />
      </div>
    ) : (
      <PosterItemBody {...props} preview={false} />
    );
  }
  return (
    <div data-block-ids={[...blocks, ...(sold ? [sold] : [])].map((block) => block.id).join(" ")} className="min-w-0" {...mark} {...aiMark(ai)}>
      <PosterItemBody {...props} preview />
    </div>
  );
}

function PosterItemBody({ item, linkStyle, surface, label, nested, gallery, featured, portfolio, preview }: ItemProps & { preview: boolean }) {
  const t = useTranslations("creator");
  switch (item.kind) {
    case "projects":
      return (
        <>
          {/* A run of work under no title still has its place in the page's outline. */}
          {nested ? null : <h2 className="sr-only">{t("portfolio.work")}</h2>}
          <ProjectsGroup
            blocks={item.blocks}
            groupIndex={Math.max(0, portfolio.runs.indexOf(item))}
            leadTaken={item === portfolio.firstRun && portfolio.taken > 0}
            taken={item === portfolio.firstRun ? portfolio.taken : 0}
            theme={portfolio.theme}
            locale={portfolio.locale}
            quotes={portfolio.quotes}
            base={portfolio.base}
            suffix={portfolio.suffix}
            onOpen={portfolio.onOpen}
            numbered={portfolio.theme.layout.headings === "marker" || portfolio.theme.layout.headings === "headline"}
          />
        </>
      );
    case "videos":
      return item.blocks.length > 1 ? <VideoRail videos={item.blocks} {...(portfolio.desk ? { desk: true } : {})} /> : <VideoFeature video={item.blocks[0]} />;
    case "products":
      return item.blocks.length > 1 ? (
        <ProductGrid products={item.blocks} surface={surface} {...(portfolio.desk ? { desk: true } : {})} />
      ) : (
        <ProductRow product={item.blocks[0]} surface={surface} />
      );
    case "apps":
      return <AppList apps={item.blocks} surface={surface} heading={nested ? "h3" : "h2"} />;
    case "rows":
      return <RowGroup blocks={item.blocks} surface={surface} label={label} now={portfolio.now} />;
    case "block":
      return (
        <PosterBlock block={item.block} linkStyle={linkStyle} surface={surface} heading={nested ? "h3" : "h2"} gallery={gallery} featured={featured} portfolio={portfolio} preview={preview} />
      );
  }
}

function PosterBlock({
  block,
  linkStyle,
  surface,
  heading,
  gallery,
  featured,
  portfolio,
  preview,
}: {
  block: Block;
  linkStyle: CreatorButtonStyle;
  surface: string;
  heading: HeadingTag;
  gallery: CreatorLayout["gallery"];
  featured?: string | undefined;
  portfolio: PortfolioContext;
  /** The dashboard's preview: a long date list is drawn whole there (ADR 0096). */
  preview: boolean;
}) {
  const t = useTranslations("creator");
  // Signposted templates (Laufbahn) read about, skills, experience and text in their own calm way.
  const signposted = portfolio.theme.layout.headings === "signpost";
  if (signposted) {
    if (block.type === "about") return <LaufbahnAbout block={block} omit={[portfolio.head?.target, portfolio.head?.employer].filter((fact) => fact !== null && fact !== undefined)} />;
    if (block.type === "tools") return <LaufbahnSkills block={block} locale={portfolio.locale} />;
    if (block.type === "timeline") return <LaufbahnTimeline block={block} locale={portfolio.locale} />;
    if (block.type === "text") {
      const letter = portfolio.section?.letter === block.id;
      const pdf = letter ? portfolio.documents?.letter : null;
      return (
        <LaufbahnText
          text={block.text}
          title={portfolio.section?.title ?? null}
          letter={letter}
          locale={portfolio.locale}
          pdf={pdf ? { href: pdf.href, filename: pdf.filename, pages: pdf.pages } : null}
          subject={letter ? (portfolio.documents?.subject ?? null) : null}
          paper={portfolio.paper ?? "light"}
        />
      );
    }
  }
  switch (block.type) {
    case "music":
      return <FeaturedRelease block={block} surface={surface} heading={heading} now={portfolio.now} />;
    case "card": {
      const product = portfolio.sales.get(block.id);
      return <FeaturedCard block={block} surface={surface} {...(portfolio.desk ? { desk: true } : {})} {...(product ? { product } : {})} />;
    }
    case "link":
      return <TextLink block={block} style={linkStyle} />;
    case "live":
      return <LiveRow block={block} surface={surface} />;
    case "events":
      return <EventTabs items={block.items} surface={surface} fold={!preview} />;
    case "shorts":
      return <ShortsRail block={block} showClipLinks={portfolio.showClipLinks} {...(portfolio.desk ? { desk: true } : {})} {...(portfolio.apart?.has(block.id) ? { apart: true } : {})} />;
    case "brands":
      // Partners with logos are tiles; clients without any logo are a list of names.
      return block.items.some((item) => hasImage(item.logo)) ? <BrandGrid block={block} {...(portfolio.desk ? { desk: true } : {})} /> : <BrandNames block={block} wide={portfolio.wide} />;
    case "about":
      // Werkbogen (marker titles) sets the lead in its display face; Tiefdruck and the others in the body face.
      return <AboutSection block={block} wide={portfolio.wide} lead={portfolio.theme.layout.headings === "marker" ? "display" : "body"} />;
    case "tools":
      return <ToolsSection block={block} />;
    case "timeline":
      return <TimelineSection block={block} locale={portfolio.locale} />;
    case "quotes":
      return <QuotesSection block={block} ownerName={portfolio.ownerName} projects={portfolio.projects} base={portfolio.base} suffix={portfolio.suffix} wide={portfolio.wide} />;
    case "contact":
      return <ContactBand block={block} now={portfolio.now} wide={portfolio.wide} />;
    case "newsletter":
      return <NewsletterCard block={block} surface={surface} heading={heading} locale={portfolio.locale} back={portfolio.base} fans={portfolio.fans} />;
    case "gallery":
      // Leuchttisch: every picture uncropped, in rows of equal height across the canvas.
      if (gallery === "justified") {
        return (
          <JustifiedRows
            items={block.images.map((image, index) => ({ key: `${String(index)}:${image.src}`, ratio: ratioOf(image), image }))}
            label={block.title ?? t("gallery")}
            canvas={portfolio.theme.layout.canvas === "full" ? "wall" : "work"}
            render={({ image }, _index, sizes) => (
              <div style={{ "--ratio": ratioOf(image) } as CSSProperties} className="relative aspect-(--ratio) w-full overflow-hidden bg-creator-surface-2">
                <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={sizes} />
              </div>
            )}
          />
        );
      }
      // Portfolios: the work in two columns, tall and square pictures alternating like a contact sheet.
      if (gallery === "grid") {
        return (
          // On the wide canvas the sheet has four columns.
          <ul aria-label={block.title ?? t("gallery")} className={cn("columns-2 gap-2", portfolio.wide && "@work:columns-4 @work:gap-4")}>
            {block.images.map((image, index) => (
              <li
                key={`${String(index)}:${image.src}`}
                className={cn("relative mb-2 break-inside-avoid overflow-hidden rounded-creator-card", portfolio.wide && "@work:mb-4", index % 3 === 0 ? "aspect-portrait" : "aspect-square")}
              >
                <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={portfolio.wide ? mediaSizes.workQuarter : mediaSizes.half} />
              </li>
            ))}
          </ul>
        );
      }
      // A canvas page (ADR 0093): from layout.work a grid across the canvas, seen whole.
      if (portfolio.desk) return <DeskGallery block={block} label={t("scroller", { title: block.title ?? t("gallery") })} />;
      return (
        // Photos hold nothing to tab to, so the region itself scrolls and takes focus (arrow keys scroll it).
        // Scroll padding as wide as the gutter puts the first snap point where the first photo starts.
        <div
          role="region"
          aria-label={t("scroller", { title: block.title ?? t("gallery") })}
          tabIndex={0}
          className={cn(railFrame, "snap-x scroll-px-creator-gutter overflow-x-auto @prose:scroll-px-0")}
        >
          {/* Four fifths of the row on a phone, so the next picture shows (audit item 12: one rule for every row, 12 px
              apart); in the column from @prose three fifths, as before. */}
          <ul className="flex gap-3 px-creator-gutter @prose:px-0">
            {block.images.map((image, index) => (
              <li key={`${String(index)}:${image.src}`} className="relative aspect-portrait w-4/5 shrink-0 snap-start overflow-hidden rounded-creator-card @prose:w-3/5">
                <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={mediaSizes.gallery} />
              </li>
            ))}
          </ul>
        </div>
      );
    case "image": {
      // A moving picture's frame has a fill of its own: until the still and the clip arrive it reads as a picture's
      // place, not a hole in the page. A still picture's frame has none, so a transparent picture keeps the page behind
      // it, as it always did.
      const stillFrame = "relative block aspect-portrait overflow-hidden rounded-creator-card";
      const frame = `${stillFrame} bg-creator-surface-2`;
      const still = <MediaImage src={block.image.src} focal={block.image.focal} alt={block.image.alt} sizes={mediaSizes.column} />;
      if (block.motion) {
        // A moving picture (ADR 0024): the clip loops over the picture, its first frame, once it is in view (still for
        // reduced motion and data saver), with a button that pauses it. A picture with an address stays one link, the
        // clip inside it and the button after it (`BlockMotion`), in the corner of the box around both. On a canvas page
        // it keeps the creator column, or, with words or links after it, leads its section as a feature: in the
        // canvas's first five columns with what follows it beside it (`deskRuns`).
        return block.url ? (
          <div data-picture-clip className="relative">
            <BlockMotion
              src={block.motion.src}
              focal={block.image.focal}
              link={{ href: block.url, className: cn("block rounded-creator-card", pressable), frame, children: still }}
            />
          </div>
        ) : (
          <span data-picture-clip className={frame}>
            {still}
            <BlockMotion src={block.motion.src} focal={block.image.focal} />
          </span>
        );
      }
      const picture = <span className={stillFrame}>{still}</span>;
      return block.url ? (
        <a href={block.url} className={cn("block rounded-creator-card", pressable)}>
          {picture}
        </a>
      ) : (
        picture
      );
    }
    case "text":
      // Paragraphs typed in the editor's text area stay paragraphs on the page; small print in the small size.
      return <p dir="auto" className={cn(block.size === "small" ? "text-small" : "text-body", "text-creator-fg-muted whitespace-pre-line")}>{ltrIslands(block.text)}</p>;
    case "divider":
      return <hr className="border-creator-line" />;
    case "video":
      return <VideoFeature video={block} />;
    case "product":
      return <ProductRow product={block} surface={surface} />;
    case "app":
      return block.id === featured ? <AppFeature block={block} surface={surface} heading={heading} /> : <AppList apps={[block]} surface={surface} heading={heading} />;
    case "repo":
      return <RepoCard block={block} surface={surface} heading={heading} />;
    // Projects never arrive one by one: `groupSections` gathers every run (see PosterItemBody).
    case "booking":
      return <BookingBlock block={block} surface={surface} heading={heading} desk={portfolio.desk === true} />;
    case "project":
    case "header":
    case "socials":
      return null;
  }
}

/** A section's item that is the booking block. */
const holdsBooking = (item: PosterItem): boolean => item.kind === "block" && item.block.type === "booking";
