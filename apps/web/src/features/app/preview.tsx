"use client";

import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, cn, Icon, IconButton, icons, mobileIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode, type RefObject } from "react";

import { themeStyle } from "@/features/creator/theme";
import { Link } from "@/i18n/navigation";

import { useFeedMerge } from "./event-feeds/feed-context";
import { PhoneFrame } from "./phone-frame";
import { usePublishing } from "./publishing/publishing-context";
import { sheetFile } from "./sheet-file";
import { useSite } from "./site-context";
import { DESK_QUERY, SIDE_PREVIEW_QUERY, useMediaQuery } from "./use-media-query";

/**
 * What stands in the phone when it has no page to show; the screen around it goes on, with everything on it that is not
 * saved yet. `onRetry`: the file that draws the page did not come, and is asked for again right here. Without it the page
 * failed while it was drawn (./preview-boundary.tsx): the next change of the page tries again, and a part of it that was
 * refused comes only with a reload, which would take what is not saved: the words say so, and leave it to the person.
 */
function PreviewUnloaded({ busy = false, onRetry }: { busy?: boolean; onRetry?: () => void }) {
  const t = useTranslations("app.crash");
  return (
    <div className="grid min-h-full place-content-center justify-items-center gap-3 p-4 text-center text-small text-creator-fg-muted">
      <p>{t("title")}</p>
      {onRetry ? (
        <Button tone="creator" size="sm" loading={busy} onClick={onRetry}>
          {t("retry")}
        </Button>
      ) : (
        <p className="text-balance">{t("body")}</p>
      )}
    </div>
  );
}

/** What every page drawn into the phone gets: the frame's scrolling screen, and what to show when it cannot be drawn. */
export interface DrawnPage {
  scroller: RefObject<HTMLDivElement | null>;
  unloaded: ReactNode;
}

/**
 * The renderer of a page (every block, every template), and what the frame does with the page once it is drawn, come in a
 * file of their own when a preview first shows: the dashboard's first load does not carry them (ADR 0008). The frame
 * stands in its size at once and only its screen waits. A file that did not come is asked for again whenever a preview
 * opens, or with its button.
 *
 * Nothing suspends here: up to the next boundary that was, on a laptop, the whole dashboard, which stayed on its splash,
 * and in the dialog of `PreviewButton` the sheet that its button sits in. React then hid that sheet and brought it back
 * after the dialog had opened, above it in Radix's layer stack: the dialog took no taps and Escape closed the sheet.
 */
export function previewFile<P extends DrawnPage>(fetchFile: () => Promise<{ Drawn: ComponentType<P> }>) {
  const file = sheetFile(fetchFile);
  return function PreviewFile(props: Omit<P, "unloaded">) {
    const here = useSyncExternalStore(file.subscribe, file.get, () => null);
    const [state, setState] = useState<"waiting" | "refused" | "again">("waiting");
    const ask = async () => {
      const came = await file.load();
      if (!came) setState("refused");
      return came;
    };
    // Before the first paint, as early as a part that suspends would ask.
    useLayoutEffect(() => void ask(), []);
    if (here) return <here.Drawn {...(props as P)} unloaded={<PreviewUnloaded />} />;
    if (state === "waiting") return null;
    const retry = async () => {
      setState("again");
      const screen = props.scroller.current;
      if (!(await ask()) || !screen) return;
      // The button leaves when the page arrives: whoever still stands on it goes on from the phone's screen.
      const at = document.activeElement;
      if (at === null || at === document.body || screen.contains(at)) screen.focus({ preventScroll: true });
    };
    return <PreviewUnloaded busy={state === "again"} onRetry={() => void retry()} />;
  };
}

const PreviewPage = previewFile(() => import("./preview-renderer"));

/**
 * What the pinned preview on a phone should show: `block` is the id of a block to bring into view, or
 * null for the top of the page. A new object asks again (the same one does not), so the preview moves
 * when the person changes something and stays where it is while they scroll it by hand.
 */
export interface PreviewFocus {
  block: string | null;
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
  const { previewPage: edited, doc, editing, account } = useSite();
  // The connected artists' shows merged in, as visitors see them (ADR 0104).
  const previewPage = useFeedMerge(edited);
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: previewPage.profile.locale === "ar" }), [doc.theme, previewPage.profile.locale]);
  const scroller = useRef<HTMLDivElement>(null);
  const hintId = useId();
  // The block open in the edit sheet (a new one shows up once its draft has something to show).
  const editingId = editing ? (editing.mode === "edit" ? editing.id : editing.block.id) : null;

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
        <PreviewPage page={previewPage} account={account.id} theme={theme} scroller={scroller} editingId={editingId} focus={focus} />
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
 * well, below `lg` between the shell's top bar and its tab bar (`between-bars`, styles/dashboard.css). Mounted only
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
          {children ?? <PhonePreview className="min-h-0 flex-1" />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
