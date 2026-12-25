"use client";

import { coverImage, FEATURED_PROJECTS, FEED_PROVIDER_NAMES, hasImage, MAX_PROJECTS, slugWord, suggestBlockOrder, type Block, type CreatorKind } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import {
  Badge,
  Button,
  cn,
  downIcon,
  duplicateIcon,
  EmptyState,
  Icon,
  IconButton,
  icons,
  initialsOf,
  Menu,
  orderIcon,
  pendingIcon,
  Switch,
  toast,
  Tooltip,
  upIcon,
} from "@linkyo/ui";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useAiQuota } from "@/features/ai/quota";
import { post } from "@/features/app-mode/bridge";
import { SortableBlocks, useSortableRow } from "@/features/directions/editor/ui";
import { thumbSizes } from "@/features/directions/editor/use-dashboard";
import { blockSummary } from "@/features/directions/editor/use-editor";
import { selfTitle } from "@/features/directions/poster/sections";
import { blockIcon } from "@/features/directions/shared/block-icons";
import { LinkGlyph, PlatformGlyph, platformName } from "@/features/directions/shared/platforms";
import { linkGlyph } from "@/features/directions/shared/link-icons";
import { remoteImageProps } from "@/features/directions/shared/remote-images";
import { Link } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";
import { haptic } from "@/lib/haptics";
import { supabaseEnabled } from "@/lib/supabase/config";

import { blankBlock } from "./blocks";
import { EDIT_PARAM, editLinkOutcome, editLinkReplaces, withoutEditParam } from "./edit-link";
import { useEventFeeds } from "./event-feeds/feed-context";
import { emptyPageAsk } from "./editor-empty";
import { shortcutText, useApplePlatform } from "./keys";
import { isPortfolioKind } from "./kinds";
import { useOwnerPicture } from "./owner-picture";
import { validatePage } from "./page-rules";
import { PreviewButton } from "./preview";
import { projectRuns } from "./project-runs";
import { ProfileSheet } from "./profile-sheet-lazy";
import { rowAnchor } from "./jump";
import { releaseBadge } from "./release-badge";
import { NAV_ANCHORS } from "./routes";
import { Screen, useShellChrome } from "./screen";
import { ProfileAvatar } from "./shell";
import { useSignUpsShown, type SignUpsState } from "./fans/sign-up-state";
import { headersOffPage, showsState } from "./shows";
import { useSite } from "./site-context";
import { UndoRedo } from "./undo-redo";
import { useFlip } from "./use-flip";
import { SIDE_PREVIEW_QUERY, useMediaQuery } from "./use-media-query";
import { AddWorkWays, PageViews } from "./work-screen";

/** ⌥↑ / ⌥↓ moves a row (brand §7: keyboard reordering). */
const reorderKey = (onMove: (delta: number) => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    onMove(event.key === "ArrowUp" ? -1 : 1);
  }
};

/**
 * `?edit=<blockId>` (the iPhone app's pushed editor, or any link) opens that block's sheet, once; an
 * unknown id opens nothing. The address loses the request first, so a reload or Back does not open the
 * sheet again. In the app, closing that sheet (saved, cancelled, or the block deleted) posts
 * `editClosed`, so the app can return to its own list; an unknown id posts `editClosed` with
 * `missing` at once; an empty id (`?edit=`) posts nothing. A second link while the first one's sheet is
 * open replaces that sheet and posts `editClosed` for the first block before the second opens.
 */
function useEditLink() {
  const { doc, edit, editing } = useSite();
  const requested = useSearchParams().get(EDIT_PARAM);
  // The block the link opened, until its sheet closes.
  const linked = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const open = useEffectEvent((id: string) => {
    const outcome = editLinkOutcome(id, doc.blocks.map((block) => block.id));
    if (!outcome) return;
    // No such block: the app hears at once that no sheet opened (a browser: nothing happens).
    if ("closed" in outcome) {
      post(outcome.closed);
      return;
    }
    // The sheet an earlier link opened gives way to this one: the app hears that it closed, first.
    const replaced = editLinkReplaces(linked.current, outcome.open);
    if (replaced) post(replaced);
    linked.current = outcome.open;
    edit({ mode: "edit", id: outcome.open });
  });
  useEffect(() => {
    if (requested === null) return;
    // `null`, never `history.state`: see setDesignTabUrl in jump.ts.
    window.history.replaceState(null, "", withoutEditParam(window.location));
    // A task later: arriving from another screen, the shell's own effect for the new path closes every
    // sheet after this one has run. Not cancelled when `requested` turns null (the line above does that).
    timer.current = window.setTimeout(() => open(requested), 0);
  }, [requested]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    const id = linked.current;
    if (!id || (editing?.mode === "edit" && editing.id === id)) return;
    linked.current = null;
    post({ type: "editClosed", id });
  }, [editing]);
}

/**
 * The page, top to bottom, exactly as visitors see it: the profile, then sections and their blocks.
 * Tap a row to edit it, switch it off to hide it. Moving rows: drag the grip (with a mouse), ⌥↑/⌥↓,
 * the ⋯ menu, or "Reorder", which shows a grip on every row (the way iOS lists do it, so a drag never
 * gets in the way of a tap or a scroll). Rows glide to their new place.
 *
 * In the dashboard (the shell) the rows read as iOS grouped lists at every width: one group per
 * section on the tinted ground, inset hairlines between rows, section titles as group headers. The
 * team area shows the same editor with its own title, as outlined cards.
 */
export function EditorScreen({ title, lead }: { title?: string; lead?: string } = {}) {
  const t = useTranslations("app.editor");
  const tNav = useTranslations("app.nav");
  const tDash = useTranslations("dashboard");
  const inShell = useShellChrome();
  const beside = useMediaQuery(SIDE_PREVIEW_QUERY);
  const tPortfolio = useTranslations("app.portfolio");
  const tDesign = useTranslations("app.design.projects");
  const tWork = useTranslations("app.work");
  const { doc, dispatch, edit, setAddOpen, label, announce, justAdded, account, site } = useSite();
  useEditLink();
  const wanted = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: doc.profile.locale === "ar" }).layout.projects, [doc.theme, doc.profile.locale]);
  const runs = useMemo(() => projectRuns(doc.blocks, wanted), [doc.blocks, wanted]);
  // The page's rules, and close to the size limit with a real account (the demo's limit is the browser's).
  // Measured as a real account stores it: the page (profile and blocks), its look, its legal details.
  const problems = useMemo(
    () => validatePage({ page: { profile: doc.profile, blocks: doc.blocks }, theme: doc.theme, legal: site.legal }, { real: supabaseEnabled }),
    [doc, site.legal],
  );
  const hasProjects = doc.blocks.some((block) => block.type === "project");
  // Past events leave the page by themselves (ADR 0097). Read at every render, so a show that ends while the list is
  // open is marked on the next change or reload. Section titles visitors do not get right now (everything under them
  // has ended): a real account's page leaves sign-up blocks out first unless they take sign-ups (the fan list on and
  // the legal notice complete, ADR 0122), as the public page does, so the mark matches it.
  const now = new Date();
  const signUps = useSignUpsShown();
  const offPage = headersOffPage(doc.blocks, now, { dropNewsletters: signUps !== "shown" });
  // "Suggest an order": the kind's order of sections, one step that one Undo takes back.
  const suggest = () => {
    const blocks = suggestBlockOrder(doc.blocks, site.kind as CreatorKind | undefined);
    if (blocks.every((block, index) => block === doc.blocks[index])) {
      toast({ title: tPortfolio("orderApplied") });
      return;
    }
    dispatch({ type: "replace", doc: { ...doc, blocks } });
    toast({ title: tPortfolio("orderApplied"), undoable: { before: doc, latestOnly: true }, action: { label: tDash("undo"), onAction: () => dispatch({ type: "undo" }) } });
  };
  // Rebuilding with AI: the owner's own page only (not the team area), while the AI is on for them.
  const ai = useAiQuota({ account: account.id });
  const [profileOpen, setProfileOpen] = useState(false);
  const [reorder, setReorder] = useState(false);
  // Reordering needs two rows; when fewer are left, the list goes back to normal (and stays there).
  if (reorder && doc.blocks.length < 2) setReorder(false);
  const arranging = reorder && doc.blocks.length > 1;
  const last = doc.blocks.length - 1;
  const empty = doc.blocks.length === 0;
  // A page made to show work starts with its first project (P-03), not with a link.
  const portfolio = isPortfolioKind(site.kind as CreatorKind | undefined);

  // A drop with the mouse is animated by the drag itself; every other move glides here.
  const dropped = useRef(false);
  useFlip(
    doc.blocks.map((block) => block.id),
    () => {
      const was = dropped.current;
      dropped.current = false;
      return was;
    },
  );

  const sections = doc.blocks.map((block, index) => {
    const opensSection = block.type === "header" || selfTitle(block) !== null;
    const nested = !opensSection && doc.blocks.slice(0, index).some((before) => before.type === "header" || selfTitle(before) !== null);
    return { block, opensSection, nested };
  });
  // A group runs from a section's start to the next one: its first and last rows get the round corners.
  const rows = sections.map((row, index) => {
    const before = sections[index - 1];
    const after = sections[index + 1];
    return {
      ...row,
      groupStart: !before || before.block.type === "header" || row.opensSection,
      groupEnd: !after || after.block.type === "header" || after.opensSection,
    };
  });

  const moveBy = (id: string, delta: number) => {
    const index = doc.blocks.findIndex((block) => block.id === id);
    const block = doc.blocks[index];
    const to = index + delta;
    // Already at the top or the bottom: nothing moves, and the history gets no empty step.
    if (!block || to < 0 || to > last) return;
    dispatch({ type: "move", id, to });
    announce(tDash("reorderAnnounce", { title: label(block), position: to + 1 }));
  };
  const addSection = () => edit({ mode: "create", block: blankBlock("header", { artist: "", newsletter: "" }) });

  // The chevron already says "open": the words "Edit profile" are only for screen readers. The id is a
  // jump target of the section panel ("Profile"): it takes focus, and Enter then opens the sheet.
  const profile = (
    <button
      type="button"
      id={NAV_ANCHORS.pageProfile}
      onClick={() => setProfileOpen(true)}
      className={cn(
        "group flex w-full min-w-0 items-center gap-4 rounded-lg p-4 text-start focus-visible:focus-ring",
        inShell
          ? "transition-colors duration-micro hover:bg-hover active:bg-pressed"
          : "border border-line bg-surface transition-[border-color,scale] duration-micro hover:border-line-input active:scale-pressed motion-reduce:active:scale-none",
      )}
    >
      <ProfileAvatar size="lg" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="sr-only">{t("editProfile")}: </span>
        {/* In their own direction (so a long Latin bio is cut at its end, also in Arabic), but aligned
            with the interface: a Latin name in an Arabic row still hugs the photo. */}
        <span dir="auto" className="truncate text-left text-body-lg font-semibold [[dir=rtl]_&]:text-right">
          {doc.profile.displayName}
        </span>
        <span dir="auto" className="truncate text-left text-small text-fg-secondary [[dir=rtl]_&]:text-right">
          {[doc.profile.tagline, doc.profile.bio].find((text) => text?.trim()) ?? t("profileEmpty")}
        </span>
      </span>
      <Icon icon={icons.next} size="md" className="shrink-0 text-fg-tertiary" />
    </button>
  );

  return (
    <Screen
      title={title ?? t("title")}
      lead={lead}
      preview="tablet"
      grow
      actions={
        <>
          <UndoRedo />
          {inShell && ai.enabled ? (
            <Button asChild variant="ghost" icon={icons.ai}>
              <Link href="/app/build?mode=rebuild">{t("withAi")}</Link>
            </Button>
          ) : null}
          {/* In the dashboard the page shows beside the list from tablets on, and phones have the top bar's eye:
              only a low window from lg has neither. The team area shows its own column from xl. */}
          {inShell && beside ? null : <PreviewButton className={inShell ? "hidden lg:inline-grid desk:hidden" : "xl:hidden"} />}
        </>
      }
    >
      {/* "Inhalte | Arbeiten" for pages that show work. */}
      {inShell ? <PageViews current="content" /> : null}
      {inShell ? <div className="rounded-lg bg-group lg:border lg:border-line">{profile}</div> : profile}

      <section aria-labelledby="blocks-title" className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* Focus lands here when the last row is deleted, so it is never lost to the top of the page. */}
          <h2 id={NAV_ANCHORS.pageContent} tabIndex={-1} className="flex-1 text-title outline-none">
            {t("blocks")}
          </h2>
          {empty ? null : <p className="text-small text-fg-secondary">{t("count", { count: doc.blocks.length })}</p>}
          {/* "Reorder" and "Done" name the state themselves, as in iOS lists, so no pressed state on top. */}
          {doc.blocks.length > 1 ? (
            <Button variant="ghost" size="sm" onClick={() => setReorder(!arranging)}>
              {arranging ? t("reorderDone") : t("reorder")}
            </Button>
          ) : null}
        </div>
        {problems.map((problem) => (
          <p key={problem} role={problem === "pageSize" ? "status" : "alert"} className="rounded-md border border-line-strong bg-surface p-3 text-small">
            {tPortfolio(problem === "tooMany" ? "tooMany" : problem === "oneContact" ? "oneContact" : problem === "slugTaken" ? "slugTaken" : "pageSize")}
          </p>
        ))}
        {arranging && hasProjects ? (
          <Button variant="ghost" icon={orderIcon} className="justify-self-start" onClick={suggest}>
            {tPortfolio("suggestOrder")}
          </Button>
        ) : null}

        {empty && emptyPageAsk(portfolio, inShell) === "work" ? (
          // A portfolio's first step is its work: the three ways to add a project, right here.
          <>
            <EmptyState framed size="lg" title={tWork("empty.title")} description={tWork("empty.body")} />
            <AddWorkWays />
          </>
        ) : empty ? (
          // Its one button adds a link, so the words ask for one (a portfolio outside the dashboard too). In a card, so
          // rounded like every in-card button; the pill is for flow footers only.
          <EmptyState
            framed
            size="lg"
            icon={icons.page}
            title={t("emptyTitle")}
            description={t("emptyBody")}
            action={
              <Button variant="primary" size="lg" icon={icons.add} onClick={() => setAddOpen(true)}>
                {t("addFirst")}
              </Button>
            }
          />
        ) : (
          <SortableBlocks
            blocks={doc.blocks}
            onMove={(id, to) => {
              dropped.current = true;
              dispatch({ type: "move", id, to });
            }}
            label={label}
            className={cn("relative grid grid-cols-1", !inShell && "gap-2")}
          >
            {(block, index) => {
              const row = rows[index];
              const run = runs.starts.get(block.id);
              const place = runs.position.get(block.id) ?? 0;
              const item = (
                <BlockRow
                  key={block.id}
                  block={block}
                  label={label(block)}
                  index={index}
                  inShell={inShell}
                  nested={row?.nested ?? false}
                  opensSection={row?.opensSection ?? false}
                  groupStart={row?.groupStart ?? true}
                  groupEnd={row?.groupEnd ?? true}
                  first={index === 0}
                  last={index === last}
                  arranging={arranging}
                  isNew={justAdded === block.id}
                  capped={place > FEATURED_PROJECTS}
                  now={now}
                  offPage={offPage.has(block.id)}
                  signUps={signUps}
                  onMove={(delta) => moveBy(block.id, delta)}
                />
              );
              if (!run || arranging) return item;
              // A run of projects is named once, with the layout the page gives it (a way to Design).
              return (
                <Fragment key={block.id}>
                  <li data-project-run className={cn("flex min-w-0 flex-wrap items-center gap-x-3", inShell ? "mt-6 ps-4 pe-2" : "mt-4")}>
                    <span className="text-small font-semibold text-fg-secondary">{tPortfolio("group", { count: run.count })}</span>
                    {/* No layout to name while the page shows none of the run's projects. */}
                    {run.layout ? (
                      <Link
                        href="/app/design"
                        className="inline-flex min-h-touch-target items-center gap-1 rounded-xs text-small font-semibold text-fg transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring"
                      >
                        {tDesign(run.layout)}
                        <Icon icon={icons.forward} size="sm" />
                      </Link>
                    ) : null}
                  </li>
                  {item}
                </Fragment>
              );
            }}
          </SortableBlocks>
        )}

        {arranging ? (
          <p className="text-small text-fg-secondary">{t("reorderHint")}</p>
        ) : inShell ? (
          // Adding content has its own door (the sidebar, the tab bar); a section is added here.
          empty ? null : (
            <Button variant="ghost" icon={icons.section} className="justify-self-start" onClick={addSection}>
              {t("addSection")}
            </Button>
          )
        ) : (
          // The team area has no Add elsewhere: both stay here, side by side where both labels fit.
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button size="lg" variant="tinted" icon={icons.add} onClick={() => setAddOpen(true)}>
              {tNav("add")}
            </Button>
            <Button size="lg" variant="ghost" icon={icons.section} onClick={addSection}>
              {t("addSection")}
            </Button>
          </div>
        )}
      </section>
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} ahead />
    </Screen>
  );
}

/** What a block without its own picture shows: the platform when we know it, else the type's icon. */
function Glyph({ block }: { block: Block }) {
  if (block.type === "socials") {
    const platform = block.items[0]?.platform;
    if (platform) return <PlatformGlyph platform={platform} size="md" />;
  }
  if (block.type === "repo") return <PlatformGlyph platform="github" size="md" />;
  if (block.type === "link" || block.type === "card") {
    return <LinkGlyph glyph={linkGlyph(block.url, block.type === "link" ? block.icon : undefined)} size="md" />;
  }
  return <Icon icon={blockIcon[block.type]} size="md" />;
}

/** The picture in a row's tile; the tile stands without it while Linkyo's own list is on its way. */
function BlockPicture({ src }: { src: string }) {
  const resolved = useOwnerPicture(src);
  return resolved ? <Image src={resolved} alt="" fill sizes={thumbSizes} className="object-cover" {...remoteImageProps(resolved)} /> : null;
}

function Thumb({ block }: { block: Block }) {
  const image =
    block.type === "project"
      ? coverImage(block)
      : block.type === "about"
        ? block.portrait
        : block.type === "music"
      ? block.cover
      : block.type === "video"
        ? block.poster
        : block.type === "product" || block.type === "card" || block.type === "image"
          ? block.image
          : block.type === "link"
            ? block.thumbnail
            : block.type === "gallery"
              ? block.images[0]
              : undefined;
  const dim = !block.visible && "opacity-secondary";
  // A project without a picture shows the first letters of its title (its card shows the title large).
  if (block.type === "project" && !hasImage(image)) {
    return (
      <span aria-hidden className={cn("grid size-control-md shrink-0 place-items-center rounded-sm bg-tinted text-small font-semibold text-tinted-fg", dim)}>
        {initialsOf(block.title) || <Icon icon={blockIcon.project} size="md" />}
      </span>
    );
  }
  if (hasImage(image)) {
    return (
      <span className={cn("relative size-control-md shrink-0 overflow-hidden rounded-sm bg-canvas-muted", dim)}>
        <BlockPicture src={image.src} />
      </span>
    );
  }
  return (
    <span className={cn("grid size-control-md shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg", dim)}>
      <Glyph block={block} />
    </span>
  );
}

/**
 * A mark about shows that have ended (ADR 0097): its words whole on one line where it fits, else on a line of its own
 * in the meta line. Only where even that line is too narrow (German "Alle Shows vorbei" beside the switch at 320 px,
 * the team area's nested rows) do its words wrap inside the mark, never cut: a status is never lost (WCAG 1.4.10). Its
 * corners make a pill on one line and stay clear of the words on two.
 */
function ShowsMark({ tone, children }: { tone?: "outline"; children: string }) {
  return (
    <Badge tone={tone} size="sm" className="h-auto min-h-5 min-w-0 max-w-full whitespace-normal rounded-sm py-0.5 text-start">
      <span className="min-w-0 break-words">{children}</span>
    </Badge>
  );
}

/** Row radius in a grouped list: round only at the ends of a group (a section). */
const groupRadius = (start: boolean, end: boolean) => (start && end ? "rounded-lg" : start ? "rounded-t-lg" : end ? "rounded-b-lg" : null);

function BlockRow({
  block,
  label,
  index,
  inShell,
  nested,
  opensSection,
  groupStart,
  groupEnd,
  first,
  last,
  arranging,
  isNew,
  capped = false,
  now,
  offPage,
  signUps,
  onMove,
}: {
  block: Block;
  label: string;
  index: number;
  /** In the dashboard: grouped rows. Outside it (the team area): outlined cards. */
  inShell: boolean;
  nested: boolean;
  opensSection: boolean;
  /** First and last row of its group (a section): round corners there, an inset hairline between. */
  groupStart: boolean;
  groupEnd: boolean;
  first: boolean;
  last: boolean;
  /** Reorder mode: a grip on every row, and nothing else to tap by mistake. */
  arranging: boolean;
  /** Just added: marked until the next change, and scrolled into view. */
  isNew: boolean;
  /** A project past the first six of its run: the page lists it under "All projects". */
  capped?: boolean;
  /** The instant the list was drawn at: which shows have ended (ADR 0097). */
  now: Date;
  /** A section title visitors do not get right now: every show under it has ended. */
  offPage: boolean;
  /** Whether sign-up blocks reach visitors (ADR 0122): else the row says why not. */
  signUps: SignUpsState;
  onMove: (delta: number) => void;
}) {
  const t = useTranslations("app.editor");
  const tShows = useTranslations("app.shows");
  const tRelease = useTranslations("app.release");
  const tPortfolio = useTranslations("app.portfolio");
  const tTypes = useTranslations("dashboard.types");
  const locale = useLocale();
  const apple = useApplePlatform();
  const { dispatch, edit, removeBlock, setAddOpen, announce, doc } = useSite();
  const sortable = useSortableRow(block.id);
  const { rowRef, rowStyle, isDragging, handleProps, dndKeyDown } = sortable;
  const metaId = useId();
  const isHeader = block.type === "header";
  // Events name the cities of their upcoming shows, or every city once all have ended (the badge says so).
  const summary = blockSummary(block, (platform) => platformName(platform as Parameters<typeof platformName>[0]), now, isRtl(locale) ? "، " : ", ");
  const shows = showsState(block, now);
  // A connected artist's dates (ADR 0104): the provider's mark, "check" when they are not on the page, none when an
  // earlier block shows them.
  const feedMark = useEventFeeds()?.markFor(block, doc.blocks, now) ?? null;
  // A release still to come: the page's own day count, in the dashboard's language (ADR 0099).
  const release = block.type === "music" ? releaseBadge(block.releaseDate, now, locale) : null;
  const scheduled = block.schedule?.from !== undefined || block.schedule?.until !== undefined;
  const onKey = reorderKey(onMove);
  const dim = !block.visible && "opacity-secondary";
  const typeName = tTypes(block.type);

  // Show where a new block went, wherever it came from (the Add sheet, the edit sheet, an undone delete).
  // The sticky bars stay clear of it through the page's scroll padding.
  useEffect(() => {
    if (!isNew) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-row="${CSS.escape(block.id)}"]`)?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [isNew, block.id]);

  const remove = () => {
    // The menu's button goes away with the row, so focus moves on: to the next row, else the previous
    // one, else the list's heading. Found before the row is gone; focused once it is.
    const row = document.querySelector(`[data-row="${CSS.escape(block.id)}"]`);
    const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
    const target = neighbour?.querySelector<HTMLElement>("[data-row-edit]") ?? document.getElementById("blocks-title");
    removeBlock(block);
    requestAnimationFrame(() => target?.focus());
  };

  // Outside Reorder mode the grip is for the mouse only (keyboards have ⌥↑/⌥↓ on the row and the ⋯
  // menu), so it is no extra tab stop. In the dashboard it sits in the row's start padding, so the
  // thumbnails line up with the profile photo.
  const grip = (
    <Tooltip content={t("gripTip")} shortcut={`${shortcutText("moveUp", apple)} ${shortcutText("moveDown", apple)}`}>
      <button
        type="button"
        {...handleProps}
        tabIndex={arranging ? 0 : -1}
        onKeyDown={(event) => {
          onKey(event);
          if (!event.defaultPrevented) dndKeyDown(event);
        }}
        aria-label={t("drag", { title: label })}
        className={cn(
          "grid h-control-md shrink-0 cursor-grab touch-none place-items-center rounded-sm layer-raised focus-visible:focus-ring active:cursor-grabbing",
          arranging
            ? "relative w-10 text-fg-secondary"
            : cn(
                // Touch screens move rows in Reorder mode; with a mouse the grip shows on hover.
                "text-fg-tertiary pointer-coarse:hidden pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100",
                inShell ? "absolute inset-y-0 start-0 my-auto w-4" : "relative w-6",
              ),
        )}
      >
        <Icon icon={icons.reorder} size={arranging ? "md" : "sm"} />
      </button>
    </Tooltip>
  );

  // The edit button holds only the title, so its name ("Edit Book me (Link)") contains everything it
  // shows (WCAG 2.5.3). It stretches over the whole row: tap anywhere but the switch and the ⋯ menu.
  const editButton = (
    <button
      type="button"
      // The section panel's page outline (a row per section) focuses this button.
      id={rowAnchor(block.id)}
      data-row-edit
      onClick={() => edit({ mode: "edit", id: block.id })}
      onKeyDown={onKey}
      aria-label={t("editItem", { title: label, type: typeName })}
      aria-describedby={isHeader && !offPage ? undefined : metaId}
      className={cn(
        "min-w-0 select-none rounded-[inherit] text-start focus-visible:outline-none",
        "after:absolute after:inset-0 after:rounded-[inherit] after:transition-colors after:duration-micro",
        "group-hover:after:bg-hover active:after:bg-pressed focus-visible:after:focus-field",
      )}
    >
      {/* Two lines before it is cut; isolated, so a Latin title in an Arabic row keeps its own order. */}
      <span
        className={cn(
          "line-clamp-2 break-words text-start",
          isHeader
            ? inShell
              ? // A section title reads as a group header. Hidden: a lighter grey, not a fainter one (contrast).
                cn("text-small font-semibold", block.visible ? "text-fg-secondary" : "text-fg-tertiary")
              : cn("text-body-lg font-semibold", dim)
            : cn("text-body leading-snug", opensSection ? "font-semibold" : "font-medium", dim),
        )}
      >
        <bdi>{label}</bdi>
      </span>
    </button>
  );

  const controls = arranging ? (
    grip
  ) : (
    <>
      <Switch
        checked={block.visible}
        onCheckedChange={() => {
          haptic();
          dispatch({ type: "toggle", id: block.id });
        }}
        label={t("visible", { title: label })}
        className="layer-raised"
      />
      <Menu
        trigger={<IconButton icon={icons.more} label={t("more", { title: label })} className="layer-raised" />}
        items={[
          { label: t("edit"), icon: icons.edit, onSelect: () => edit({ mode: "edit", id: block.id }) },
          { label: t("addBelow"), icon: icons.add, onSelect: () => setAddOpen(true, index + 1) },
          ...(first ? [] : [{ label: t("moveUp"), icon: upIcon, shortcut: shortcutText("moveUp", apple), onSelect: () => onMove(-1) }]),
          ...(last ? [] : [{ label: t("moveDown"), icon: downIcon, shortcut: shortcutText("moveDown", apple), onSelect: () => onMove(1) }]),
          // A page has one contact block, and at most MAX_PROJECTS projects: neither gets a copy then.
          ...(block.type === "contact" || (block.type === "project" && doc.blocks.filter((other) => other.type === "project").length >= MAX_PROJECTS)
            ? []
            : [
                {
                  label: t("duplicate"),
                  icon: duplicateIcon,
                  onSelect: () => {
                    dispatch({ type: "duplicate", id: block.id, word: slugWord(doc.profile.locale) });
                    announce(t("duplicated", { title: label }));
                  },
                },
              ]),
          { label: t("delete"), icon: icons.delete, destructive: true, onSelect: remove },
        ]}
      />
    </>
  );

  if (isHeader) {
    return (
      <li
        ref={rowRef}
        style={rowStyle}
        data-row={block.id}
        className={cn(
          "group relative flex min-w-0 items-center gap-3 transition-[opacity,scale,background-color] duration-standard ease-standard",
          isDragging && "layer-raised scale-lift",
          // A section title, not a box: a group header in the dashboard.
          inShell ? "mt-6 rounded-sm ps-4 pe-2" : "mt-4 rounded-md py-1 pe-1",
          // The mark below takes a line of its own, as wide as the row: at 320 px it would not fit beside the switch.
          offPage && "flex-wrap gap-y-1",
        )}
      >
        {arranging ? null : grip}
        {inShell ? null : (
          <span className={cn("grid size-control-md shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg", dim)}>
            <Icon icon={icons.section} size="md" />
          </span>
        )}
        <div className="grid min-w-0 flex-1 rounded-[inherit]">{editButton}</div>
        {controls}
        {/* Off the page while everything under it is shows that have ended (ADR 0097): said in words, not by colour.
            It describes the title's button and lets taps through to the row. It starts where the row's content does:
            the title in the dashboard, the section icon in the team area (past the mouse's grip). Outlined: the
            neutral fill is the very ground a section title stands on. */}
        {offPage ? (
          <span
            id={metaId}
            className={cn("pointer-events-none flex min-w-0 basis-full", !inShell && !arranging && "pointer-fine:ps-[calc(var(--spacing-6)+var(--spacing-3))]")}
          >
            <ShowsMark tone="outline">{tShows("headerShowsPast")}</ShowsMark>
          </span>
        ) : null}
      </li>
    );
  }

  return (
    <li
      ref={rowRef}
      style={rowStyle}
      data-row={block.id}
      // eslint-disable-next-line linkyo/no-hand-built-card -- a sortable row: its frame and fill are states (dragged, new, grouped)
      className={cn(
        "group relative flex min-w-0 items-center gap-3 transition-[opacity,scale,background-color] duration-standard ease-standard",
        inShell
          ? cn(
              "min-h-control-xl py-2 ps-4 pe-2",
              isDragging
                ? "layer-raised scale-lift rounded-lg border border-primary bg-group"
                : cn(
                    isNew ? "bg-selected motion-safe:animate-pop-in" : "bg-group",
                    groupRadius(groupStart, groupEnd),
                    // Phones set the group apart by its fill alone; wide screens add a hairline around it.
                    "lg:border-x lg:border-line",
                    groupStart && "lg:border-t",
                    groupEnd && "lg:border-b",
                    // Inset hairline between rows, starting at the text as in iOS lists.
                    !groupStart && "before:absolute before:start-16 before:end-0 before:top-0 before:border-t before:border-line",
                  ),
            )
          : cn(
              "rounded-lg border p-2 pe-1",
              isNew ? "bg-selected motion-safe:animate-pop-in" : "bg-surface",
              isDragging ? "layer-raised scale-lift border-primary" : "border-line",
              nested && "ms-4 md:ms-6",
            ),
        opensSection && "mt-3",
      )}
    >
      {arranging ? null : grip}
      <Thumb block={block} />
      <div className="grid min-w-0 flex-1 gap-0.5 rounded-[inherit]">
        {editButton}
        {/* Not part of the button's name (it describes it): taps go through to the row. */}
        {/* Wraps when the marks do not fit beside the type (a phone at 320 px), so nothing runs under the switch:
            a mark is never broken, and the summary is cut before anything else. */}
        <span id={metaId} className="pointer-events-none flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-fg-secondary">
          {!block.visible ? <Badge size="sm">{t("hidden")}</Badge> : null}
          {/* Shows whose day is over everywhere are not on the page (ADR 0097); they stay saved here. */}
          {shows ? <ShowsMark>{shows.all ? tShows("showsAllPast") : tShows("showsPast", { count: shows.ended })}</ShowsMark> : null}
          {/* A sign-up block visitors do not get (ADR 0122): the fan list is not on yet, or the legal notice is missing. */}
          {block.type === "newsletter" && signUps !== "shown" ? <Badge size="sm">{t(signUps === "legal" ? "newsletterLegal" : "newsletterHidden")}</Badge> : null}
          {feedMark ? (
            <Badge size="sm" tone={feedMark.problem ? "warning" : "neutral"}>
              {feedMark.problem ? null : <Icon icon={icons.refresh} size="sm" />}
              {t.rich(feedMark.problem ? "feedProblem" : "feedBadge", { provider: FEED_PROVIDER_NAMES[feedMark.provider], bdi: (chunks) => <bdi>{chunks}</bdi> })}
            </Badge>
          ) : null}
          {/* Written by the AI and not edited since (an edit makes it the owner's: "ai-edited"). */}
          {block.origin === "ai" ? (
            <Badge size="sm">
              <Icon icon={icons.ai} size="sm" />
              {t("aiTag")}
            </Badge>
          ) : null}
          {block.highlight ? (
            <Badge tone="primary" size="sm">
              {t("featured")}
            </Badge>
          ) : null}
          {/* A release that is not out yet (ADR 0099): compact words beside an hourglass ("In 3 Tagen", from 100 days
              out the date), the full sentence for screen readers. Never cut: its words wrap inside it, as ShowsMark's. */}
          {release ? (
            <Badge size="sm" data-release-badge={release.phase} className="h-auto min-h-5 min-w-0 max-w-full whitespace-normal rounded-sm py-0.5 text-start">
              <Icon icon={pendingIcon} size="sm" className="shrink-0" />
              <span aria-hidden className="min-w-0 break-words">
                {release.phase === "later" ? release.date : tRelease("badgeShort", { days: release.days, count: release.count })}
              </span>
              <span className="sr-only">
                {release.phase === "later" ? tRelease("badgeLater", { date: release.date }) : tRelease("badge", { days: release.days, count: release.count })}
              </span>
            </Badge>
          ) : null}
          {scheduled ? <Icon icon={icons.booking} size="sm" label={t("scheduled")} /> : null}
          {capped ? <Badge size="sm">{tPortfolio("capNote")}</Badge> : null}
          {typeName !== label || summary ? (
            // The type and the summary stay on one line together; only the summary is cut.
            <span className="flex min-w-0 items-center gap-2">
              {typeName !== label ? <span className="shrink-0">{typeName}</span> : null}
              {summary ? (
                <>
                  {typeName !== label ? <span aria-hidden>·</span> : null}
                  <span dir="auto" className="truncate">
                    {summary}
                  </span>
                </>
              ) : null}
            </span>
          ) : null}
        </span>
      </div>
      {controls}
    </li>
  );
}
