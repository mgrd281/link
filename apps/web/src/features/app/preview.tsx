"use client";

import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, cn, Icon, IconButton, icons, mobileIcon } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import { Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { themeStyle } from "@/features/creator/theme";
import { Link } from "@/i18n/navigation";

import { useFeedMerge } from "./event-feeds/feed-context";
import { usePublishing } from "./publishing/publishing-context";
import { useSite } from "./site-context";
import { DESK_QUERY, SIDE_PREVIEW_QUERY, useMediaQuery } from "./use-media-query";

// The creator page's renderer (every block, every template) comes in its own chunk, loaded when a
// preview first shows: the dashboard's first load does not carry it (ADR 0008).
// The page's renderer, with the bookings offer merged in while bookings are on (preview-renderer.tsx): a lazy chunk.
const PosterRenderer = dynamic(() => import("./preview-renderer").then((module) => module.BookingPreviewRenderer));

/** How far down an element sits inside a scroller's content (layout positions, so transforms don't count). */
function offsetWithin(element: HTMLElement, scroller: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== scroller && scroller.contains(node)) {
    top += node.offsetTop;
    node = node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
  }
  return top;
}

/**
 * What the pinned preview on a phone should show: `block` is the id of a block to bring into view, or
 * null for the top of the page. A new object asks again (the same one does not), so the preview moves
 * when the person changes something and stays where it is while they scroll it by hand.
 */
export interface PreviewFocus {
  block: string | null;
}

/**
 * A phone around a creator's page and a rounded screen. The size comes from `className` (a width cap
 * by default); the screen fills the frame.
 *
 * - `bezel` (the default): a dark bezel, the same everywhere, so the page's own colours stand out.
 *   Concentric: the frame's radius (28) is the screen's (20) plus its padding (8).
 * - `hairline`: no bezel, only a hairline edge and nothing between it and the page. For the small
 *   copy pinned under the bar of a phone, where eight dark pixels on every side were the heaviest
 *   thing on a light screen.
 */
export function PhoneFrame({ children, className, frame = "bezel" }: { children: ReactNode; className?: string | undefined; frame?: "bezel" | "hairline" }) {
  const bezel = frame === "bezel";
  return (
    <div className={cn("relative mx-auto w-full max-w-preview overflow-hidden border border-line-strong", bezel ? "rounded-xl bg-ink p-2" : "rounded-lg", className)}>
      <div className={cn("relative size-full overflow-hidden", bezel ? "rounded-lg" : "rounded-[inherit]")} style={{ transform: "translateZ(0)" }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Moves the preview's own scroller (never the dashboard around it, which `scrollIntoView` would also
 * move) so `element` sits a third of the way down, or to the top without one. Instantly under
 * reduced motion.
 */
function showInPreview(box: HTMLElement, element: HTMLElement | null) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollTo({ top: element ? Math.max(0, offsetWithin(element, box) - box.clientHeight / 3) : 0, behavior: reduced ? "auto" : "smooth" });
}

/**
 * The creator's page, rendered by the real renderer at phone width (container queries do the rest).
 * It is a picture of the page, not a second app: the page inside is inert, so its links, players and
 * headings stay out of the way (no navigating the dashboard away, no second h1). The frame itself
 * can still be scrolled, with the keyboard too. With `hint` (only where an "Open" link sits next to
 * it), screen readers are told the frame is view only and "Open" shows the real page.
 *
 * The preview follows the block open in the edit sheet. A screen that is not editing a block can ask
 * for a part with `focus` (Design: the buttons while you change their style, the name for the fonts).
 */
export function PhonePreview({ className, hint = false, frame, focus }: { className?: string; hint?: boolean; frame?: "bezel" | "hairline"; focus?: PreviewFocus | undefined }) {
  const t = useTranslations("app.preview");
  const tCreator = useTranslations("creator.portfolio");
  const { previewPage: edited, doc, editing, account } = useSite();
  // The connected artists' shows merged in, as visitors see them (ADR 0104).
  const previewPage = useFeedMerge(edited);
  // A project opened in place (a tap on its card), and the way back (its "Back to …" button).
  const [opened, setOpened] = useState<string | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: previewPage.profile.locale === "ar" }), [doc.theme, previewPage.profile.locale]);
  const scroller = useRef<HTMLDivElement>(null);
  const hintId = useId();
  // The block open in the edit sheet (a new one shows up once its draft has something to show).
  const editingId = editing ? (editing.mode === "edit" ? editing.id : editing.block.id) : null;
  // The block the preview last scrolled to, so typing in it does not pull the preview back each time.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !editingId) {
      shown.current = null;
      return;
    }
    const element = box.querySelector<HTMLElement>(`[data-block-ids~="${CSS.escape(editingId)}"]`);
    if (!element) return;
    // Outlined while it is being edited, so the eye finds the change.
    element.dataset.editing = "";
    if (shown.current !== editingId) {
      shown.current = editingId;
      showInPreview(box, element);
    }
    return () => {
      delete element.dataset.editing;
    };
  }, [editingId, previewPage]);
  // A part asked for by the screen (not an edit): moves once per ask, not each time the page changes.
  useEffect(() => {
    const box = scroller.current;
    if (!box || !focus) return;
    // Without a block, the page's name: under a photo a small copy would show the photo alone.
    showInPreview(box, box.querySelector<HTMLElement>(focus.block ? `[data-block-ids~="${CSS.escape(focus.block)}"]` : "h1"));
  }, [focus]);
  // A project page starts at its top, and so does the portfolio it returns to.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [opened]);

  /**
   * The page inside is inert (no links that leave the dashboard, no players, nothing to tab into), so
   * a tap lands on the frame. Only a project's card and the way back are let through: the frame
   * looks up what lies under the finger and presses it if it is one of those.
   */
  useEffect(() => {
    const box = scroller.current;
    const page = content.current;
    const titles = previewPage.blocks.flatMap((block) => (block.type === "project" && block.title ? [block.title] : []));
    if (!box || !page || titles.length === 0) return;
    const back = tCreator("backTo", { name: previewPage.profile.displayName });
    const tap = (event: MouseEvent) => {
      page.inert = false;
      try {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button");
        const name = control?.getAttribute("aria-label") ?? control?.textContent ?? "";
        const allowed = control && page.contains(control) && (name.trim() === back || titles.some((title) => name.includes(title)));
        if (allowed) control.click();
      } finally {
        page.inert = true;
      }
    };
    box.addEventListener("click", tap);
    return () => box.removeEventListener("click", tap);
  }, [previewPage, tCreator]);

  return (
    <PhoneFrame className={className} {...(frame ? { frame } : {})}>
      <div
        ref={scroller}
        // The screen is the page's own colour from top to bottom: a short page fills it (the page grows
        // to the screen's height) instead of leaving the frame's black below it, and so does the
        // overscroll. The edited block gets an outline (never a shadow) in the page's own accent, which
        // the theme engine keeps readable on the page's background, dark or light.
        style={themeStyle(theme)}
        className="absolute inset-0 overflow-y-auto overscroll-contain bg-creator-bg [--color-focus:var(--creator-accent-text)] focus-visible:focus-field [&_[data-editing]]:rounded-creator-card [&_[data-editing]]:[--color-focus:var(--creator-accent-text)] [&_[data-editing]]:focus-ring"
        tabIndex={0}
        role="region"
        aria-label={t("region", { name: previewPage.profile.displayName })}
        aria-describedby={hint ? hintId : undefined}
      >
        {/* A grid that is at least the screen's height: the page in it stretches to fill it. */}
        <div ref={content} inert className="grid min-h-full">
          {/* `preview` already keeps the visitor's privacy notice out (the renderer lists no providers). */}
          <PosterRenderer
            page={previewPage}
            account={account.id}
            theme={theme}
            preview
            openProject={opened ? { id: opened, onBack: () => setOpened(null) } : undefined}
            onOpenProject={setOpened}
          />
        </div>
      </div>
      {hint ? (
        <p id={hintId} className="sr-only">
          {t("regionHint")}
        </p>
      ) : null}
    </PhoneFrame>
  );
}

/** The first width of the column beside a screen: laptops, or already tablets (Page, Arbeiten and Design). */
type AsideFrom = "desk" | "md";

/**
 * Wide screens: a preview stays in view next to whatever you edit. Compact (320 px) from the desk
 * breakpoint, so a 13–14" laptop window sees it too; full width from xl. With `from="md"` tablets have it as
 * well, below `lg` between the shell's top bar and its tab bar (`between-bars`, globals.css). Mounted only
 * where it shows, so smaller screens do not render it twice. Its header shares the 64 px toolbar line with
 * the sidebar logo and the screen's toolbar; the frame ends 16 px above the window's bottom. `label` names the
 * column and its header, `openHref` is where "Open" leads (inside the dashboard: an eye), `children`
 * the frame (`PreviewAside`: the page; the media kit's editor: its kit, ADR 0095).
 */
export function PreviewColumn({ label, openHref, from = "desk", children }: { label: string; openHref: string; from?: AsideFrom; children: ReactNode }) {
  const t = useTranslations("app.preview");
  const tablets = from === "md";
  const shown = useMediaQuery(tablets ? SIDE_PREVIEW_QUERY : DESK_QUERY);
  if (!shown) return null;
  return (
    <aside
      data-preview-aside={from}
      aria-label={label}
      className={cn(
        "sticky top-0 hidden h-dvh w-preview-column-compact shrink-0 flex-col gap-3 border-s border-line bg-canvas-muted px-4 pb-4 xl:w-preview-column",
        tablets ? "max-lg:between-bars md:flex" : "desk:flex",
      )}
    >
      <div className="flex h-16 shrink-0 items-center justify-between gap-2">
        <p className="text-small font-medium">{label}</p>
        <Link
          href={openHref}
          className="relative inline-flex h-control-sm items-center gap-2 rounded-sm px-2 text-small font-semibold text-link transition-colors before:absolute before:inset-x-0 before:-inset-y-2 pointer-fine:before:hidden duration-micro hover:text-link-hover focus-visible:focus-ring"
        >
          {t("open")}
          {/* The page opens inside the dashboard: an eye, not the "leave the app" arrow. */}
          <Icon icon={icons.preview} size="sm" />
        </Link>
      </div>
      {children}
    </aside>
  );
}

/**
 * What the preview is called: "Live-Vorschau", or "Vorschau deiner Änderungen" while manual publishing is on
 * (ADR 0098), where the page shown is the creator's, not yet the visitors'. The team area has no publishing.
 */
function usePreviewLabel(): string {
  const t = useTranslations("app");
  return usePublishing()?.manual ? t("preview.labelManual") : t("preview.label");
}

/** The page beside the screen (`Screen`'s `preview`): the live page in a phone frame. */
export function PreviewAside({ from }: { from: AsideFrom }) {
  const label = usePreviewLabel();
  const { previewHref } = useSite();
  return (
    <PreviewColumn label={label} openHref={previewHref} from={from}>
      <PhonePreview hint className="min-h-0 flex-1 max-w-preview-compact xl:max-w-preview" />
    </PreviewColumn>
  );
}

/**
 * The team area's column (outside the dashboard shell): extra-wide screens only, as before. Its
 * width includes the padding, so the frame ends inside the window instead of 32 px below it. Its own
 * marker (not data-preview-aside, which reserves the column earlier) keeps side panels clear of it.
 */
export function PlainPreviewAside() {
  const t = useTranslations("app.preview");
  const label = usePreviewLabel();
  const { previewHref } = useSite();
  return (
    <aside
      data-plain-preview-aside
      aria-label={label}
      className="sticky top-0 hidden h-dvh w-[calc(var(--container-preview)+var(--spacing-8))] shrink-0 flex-col gap-3 border-s border-line bg-canvas-muted p-4 xl:flex"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-small font-medium">{label}</p>
        <Link href={previewHref} className="inline-flex h-control-sm items-center gap-2 rounded-sm px-2 text-small font-medium text-link hover:bg-hover focus-visible:focus-ring">
          {t("open")}
          <Icon icon={icons.preview} size="sm" />
        </Link>
      </div>
      <PhonePreview hint className="min-h-0 flex-1" />
    </aside>
  );
}

/**
 * Smaller screens: one tap shows the page full-height, one tap back. `title` and `children` show something
 * else in its place (the media kit's editor: its kit, ADR 0095); the button keeps its words.
 */
export function PreviewButton({ className, label, title, children }: { className?: string | undefined; label?: "full" | "icon"; title?: string | undefined; children?: ReactNode }) {
  const t = useTranslations("app.preview");
  const shownLabel = usePreviewLabel();
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        {label === "full" ? (
          <Button icon={mobileIcon} className={className}>
            {t("show")}
          </Button>
        ) : (
          <IconButton icon={mobileIcon} label={t("show")} className={className} />
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="layer-modal fixed inset-0 bg-scrim motion-safe:animate-fade-in" />
        {/* Focus starts on the dialog, not on its close button: focused by the dialog itself, that button opened its
            tooltip over the preview, and the first Escape only closed the tooltip. Tab reaches the button next. */}
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current?.focus();
          }}
          className="layer-modal fixed inset-0 flex flex-col gap-3 p-3 outline-none motion-safe:animate-pop-in sm:p-6"
        >
          <div className="mx-auto flex w-full max-w-preview items-center justify-between gap-2">
            <Dialog.Title className="rounded-full border border-line bg-surface-elevated px-3 py-1 text-small font-medium text-fg">{title ?? shownLabel}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton icon={icons.close} label={t("close")} variant="secondary" />
            </Dialog.Close>
          </div>
          {/* The page's renderer (and the media kit's) is a lazy chunk. Its first load waits here, inside the dialog:
              without this boundary it suspended up to one outside the sheet the button sits in. React then hid the
              sheet and brought it back after the dialog had opened, which put the sheet above the dialog in Radix's
              layer stack: on a phone the dialog took no taps (its X could not be pressed) and Escape closed the sheet. */}
          <Suspense fallback={<div className="min-h-0 flex-1" />}>{children ?? <PhonePreview className="min-h-0 flex-1" />}</Suspense>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
