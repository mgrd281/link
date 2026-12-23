"use client";

import { cn, Icon, IconButton, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";
import { Link, usePathname } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";

import { PlainPreviewAside, PreviewAside } from "./preview";
import { PublishButton } from "./publishing/publish-button";
import { PublishPanel } from "./publishing/publish-panel";
import { usePublishing } from "./publishing/publishing-context";
import { TAB_HREF, WORK_HREF } from "./routes";
import { useSite } from "./site-context";
import { useScrolled } from "./use-scrolled";

/**
 * Set by the dashboard shell (AppShell). `navigated`: the user has moved inside the app since it
 * loaded; `pop`: that last move came from the browser's history (Back, Safari's edge swipe);
 * `fromNav`: it came from the chrome (the rail, the section panel, the tab bar), whose tapped item
 * stays where it is and keeps focus. Outside the shell (the team area) there is none, and screens
 * keep their own simple header. `panel`: the place shows the section panel on wide screens (the
 * screen then starts beside it; without one it is centred in the room it has).
 */
export interface ShellChrome {
  navigated: boolean;
  pop: boolean;
  fromNav: boolean;
  panel: boolean;
}

export const ShellChromeContext = createContext<ShellChrome | null>(null);

/** True inside the dashboard shell. */
export function useShellChrome(): boolean {
  return useContext(ShellChromeContext) !== null;
}

/**
 * Set by the shell: goes back to `target` through the browser's history when that is where the user
 * just came from (so history and Safari's swipe stay in step) and says whether it did.
 */
export const ShellBackContext = createContext<((target: string) => boolean) | null>(null);

/**
 * "‹ Start", "‹ Einstellungen": back to the parent screen. A real link (it opens in a new tab, and
 * works before scripts load); in the app it steps back through history when the parent is the
 * previous page. The name says what it does: "Zurück: Start".
 */
export function BackLink({ href, label, variant = "bar", className }: { href: string; label: string; variant?: "bar" | "toolbar"; className?: string }) {
  const t = useTranslations("app");
  const goBack = useContext(ShellBackContext);
  return (
    <Link
      href={href}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (goBack?.(href)) event.preventDefault();
      }}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 rounded-sm pe-2 text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring",
        variant === "bar" ? "h-touch-target max-w-full text-body font-semibold" : "h-control-sm shrink-0 text-small font-semibold",
        className,
      )}
    >
      <Icon icon={icons.previous} size={variant === "bar" ? "md" : "sm"} className="shrink-0" />
      <span className="sr-only">{t("back")}: </span>
      <span className="truncate">{label}</span>
    </Link>
  );
}

/**
 * Undo / redo for everything on the page (also ⌘Z / ⇧⌘Z). In Arabic "back" points right, so the
 * arrows are mirrored there, like the chevrons elsewhere in the dashboard.
 */
export function UndoRedo() {
  const t = useTranslations("app");
  const { dispatch, canUndo, canRedo } = useSite();
  return (
    <div className="flex items-center gap-1">
      <IconButton icon={icons.undo} label={t("undo")} shortcut="⌘Z" disabled={!canUndo} onClick={() => dispatch({ type: "undo" })} />
      <IconButton icon={icons.redo} label={t("redo")} shortcut="⇧⌘Z" disabled={!canRedo} onClick={() => dispatch({ type: "redo" })} />
    </div>
  );
}

interface ScreenProps {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /**
   * The live page beside the screen, from the desk breakpoint. "tablet": already from `md` (Page, Arbeiten and
   * Design), except on a window as low as a phone held sideways. Outside the shell both are the same (from `xl`).
   */
  preview?: boolean | "tablet";
  /** A wider column (Statistik, Home's two columns, Invite). */
  wide?: boolean;
  /**
   * From the laptop width (`lg`) the column takes the content width as `wide` does, while phones and
   * tablets keep the reading width. For a screen that has the room (a grid, a list, groups that stand in
   * two columns): it shares its edges with Home, and no dead gutters are left at 1920. Without it the
   * column stops at `layout.column-wide`, as a form should.
   */
  grow?: boolean;
  /** A pushed screen (a Settings pane): the desktop toolbar leads with "‹ label". */
  back?: { href: string; label: string } | undefined;
  /**
   * Something else beside the screen in place of the live page (`PreviewColumn`): the media kit's editor shows
   * its kit (ADR 0095). Inside the shell only.
   */
  previewAside?: ReactNode;
}

/** A dashboard screen: title + actions, a readable column, and (optionally) the live page beside it. */
export function Screen(props: ScreenProps) {
  const chrome = useContext(ShellChromeContext);
  return chrome ? <ShellScreen {...props} chrome={chrome} /> : <PlainScreen {...props} />;
}

/**
 * Content and toolbar share one column on every wide screen. Beside the section panel the column
 * starts at its edge, as a detail pane does: x = 288 with the panel open (rail 64 + panel 184 + 40),
 * x = 104 with it folded (rail 64 + 40). Places without a panel centre the column in their room.
 */
const gutters =
  "pl-[max(var(--spacing-4),env(safe-area-inset-left))] pr-[max(var(--spacing-4),env(safe-area-inset-right))] md:pl-[max(var(--spacing-8),env(safe-area-inset-left))] md:pr-[max(var(--spacing-8),env(safe-area-inset-right))] lg:ps-10 lg:pe-8";

/**
 * Inside Linkyo's iPhone app the web's bars are hidden (ADR 0087), and with them the publish buttons: these
 * screens start with the publish panel there instead (ADR 0098). Home, Page, Arbeiten and Design.
 */
const APP_PUBLISH_PANEL: readonly string[] = [TAB_HREF.home, TAB_HREF.page, WORK_HREF, TAB_HREF.design];

/**
 * Inside the shell. Phones: an iOS large title that scrolls up under the top bar (which then shows the
 * name). Wide screens: a sticky 64 px toolbar with the title and the screen's actions, on the solid
 * ground; its hairline appears only once content scrolls under it. One h1 either way.
 */
function ShellScreen({ title, lead, actions, children, preview = false, wide = false, grow = false, back, previewAside, chrome }: ScreenProps & { chrome: ShellChrome }) {
  const scrolled = useScrolled();
  const rtl = isRtl(useLocale());
  const heading = useRef<HTMLHeadingElement>(null);
  // Manual publishing (ADR 0098): "Änderungen veröffentlichen" after the screen's own actions (laptops; phones
  // have it in the top bar), and in the iPhone app the panel at the top of Home, Page, Arbeiten and Design.
  const publishing = usePublishing();
  const publishable = publishing?.manual === true && publishing.unpublished;
  const app = useAppMode();
  const pathname = usePathname();
  const appPanel = app && APP_PUBLISH_PANEL.includes(pathname);
  // A pane opened from inside the app (a Settings row) slides in from the reading direction and takes
  // focus, as a pushed screen does on iOS. Moves through history skip both: Safari has already
  // animated its snapshot, and a direct load has nothing to come from. So do moves from the chrome
  // (the section panel's Account → Page address): the tapped item stays put and keeps focus.
  const [pushed] = useState(() => back !== undefined && chrome.navigated && !chrome.pop && !chrome.fromNav);
  useEffect(() => {
    if (pushed) heading.current?.focus({ preventScroll: true });
  }, [pushed]);
  // Phones and tablets keep the reading width; laptops get the wide column (layout.column-wide), or
  // the content width where the screen has the room for it (`grow`, `wide`): one start edge for all.
  // A wide screen beside the section panel (Statistik, Einladen) is anchored at the panel's edge: from
  // 2xl it may take `layout.content-wide`, so at 1920 it reaches the window's end instead of leaving a
  // band of about 500 px free (leftover 1). Centred wide screens (Home) keep `content`.
  const column = wide ? cn("max-w-content", chrome.panel && "2xl:max-w-content-wide") : cn("max-w-prose", grow ? "lg:max-w-content" : "lg:max-w-column-wide");
  // Beside the section panel the column hugs it (a detail pane); alone, it is centred.
  const align = chrome.panel ? "lg:mx-0" : null;
  return (
    <div className="flex min-w-0">
      <div
        className={cn("min-w-0 flex-1", pushed && "motion-safe:animate-page-in")}
        // page-in comes from the end side (--step 1); in Arabic the reading direction is mirrored.
        style={pushed && rtl ? ({ "--step": -1 } as CSSProperties) : undefined}
      >
        <header
          data-app-toolbar
          data-scrolled={scrolled ? "" : undefined}
          className={cn(
            gutters,
            "pt-6 lg:layer-sticky lg:sticky lg:top-0 lg:h-16 lg:border-b lg:border-transparent lg:bg-canvas-muted lg:pt-0 lg:transition-colors lg:duration-micro lg:data-[scrolled]:border-line",
          )}
        >
          <div className={cn("mx-auto flex items-end gap-3 lg:h-full lg:items-center", align, column)}>
            {back ? <BackLink href={back.href} label={back.label} variant="toolbar" className="max-lg:hidden" /> : null}
            <h1
              ref={heading}
              tabIndex={-1}
              // wrap-anywhere: a long unbroken name in a greeting ("Hallo {name}") breaks into the second line
              // instead of being cut at the edge without its ellipsis.
              className="min-w-0 flex-1 text-h2 tracking-tight text-balance wrap-anywhere outline-none max-lg:line-clamp-2 lg:truncate lg:text-h3"
            >
              {title}
            </h1>
            {actions || publishable ? (
              // The publish button alone is a laptop control: the box then takes no room on phones.
              <div className={cn("flex shrink-0 flex-wrap items-center gap-2", !actions && "max-lg:hidden")}>
                {actions}
                <PublishButton placement="toolbar" />
              </div>
            ) : null}
          </div>
        </header>
        <div className={cn(gutters, "pt-4 pb-10 lg:pt-2")}>
          <div data-screen-column className={cn("mx-auto grid grid-cols-1 gap-6", align, column)}>
            {appPanel ? <PublishPanel /> : null}
            {lead ? <div className="text-small text-fg-secondary">{lead}</div> : null}
            {children}
          </div>
        </div>
      </div>
      {previewAside ?? (preview ? <PreviewAside from={preview === "tablet" ? "md" : "desk"} /> : null)}
    </div>
  );
}

/**
 * Outside the shell (the team area): the title in the column, as it always was. A wide screen (lists,
 * logs, tiles) grows to `layout.content-wide` from 2xl, so its tables use the room a large screen has
 * instead of stopping at `content` with 300 px unused on each side at 1920.
 */
function PlainScreen({ title, lead, actions, children, preview = false, wide = false, back }: ScreenProps) {
  return (
    <div className="flex min-w-0">
      <div className="min-w-0 flex-1">
        <div className={cn("mx-auto grid grid-cols-1 gap-6 px-4 pb-10 md:px-8", back ? "pt-3 lg:pt-6" : "pt-6 lg:pt-10", wide ? "max-w-content 2xl:max-w-content-wide" : "max-w-prose")}>
          <header className="grid grid-cols-1 gap-1">
            {/* A pushed screen (one customer): "‹ Alle Kunden" above its title, where a phone's thumb and a
                laptop's eye look for the way back; 32 px to see, 48 px to a finger. */}
            {back ? (
              <BackLink
                href={back.href}
                label={back.label}
                variant="toolbar"
                className="relative max-w-full justify-self-start before:absolute before:inset-x-0 before:-inset-y-2 pointer-fine:before:hidden"
              />
            ) : null}
            <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
              {/* A greeting names someone, and a username may be 30 letters without a break: the words break
                  anywhere rather than widen the page or run under the actions beside them (WCAG 1.4.10). On a phone the
                  lead has the whole width below title and actions (`contents` puts it into their row), and actions
                  without room beside the title take a line of their own. */}
              <div className="contents md:grid md:min-w-0 md:flex-1 md:gap-1">
                {/* Focusable by script, as in the shell: where the focus goes when what had it is gone. */}
                <h1 tabIndex={-1} className="min-w-0 grow text-h2 wrap-anywhere outline-none">
                  {title}
                </h1>
                {lead ? <div className="order-last basis-full text-small text-fg-secondary">{lead}</div> : null}
              </div>
              {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
            </div>
          </header>
          {children}
        </div>
      </div>
      {preview ? <PlainPreviewAside /> : null}
    </div>
  );
}

/**
 * Independent groups that stand in two columns once the screen's column has the room for two
 * (`layout.column-wide`, a container query), as Home's cards do, and in one column below that. CSS
 * columns keep the phone's order: reading and focus run down the first column, then the second. Every
 * direct child is one group and is never split between the columns.
 */
export function ColumnGroups({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className="-mb-6 *:mb-6 *:break-inside-avoid @column-wide:columns-2 @column-wide:gap-6">{children}</div>
    </div>
  );
}

/**
 * A card on the ground; the dashboard's basic surface. In the app shell it is a group: the group
 * fill, outlined only on wide screens (phones set it apart by the fill alone, as iOS does).
 */
export function Panel({ children, className, title, action, id }: { children: ReactNode; className?: string; title?: string; action?: ReactNode; id?: string }) {
  return (
    <section
      aria-labelledby={title && id ? id : undefined}
      className={cn(
        "grid min-w-0 grid-cols-1 content-start gap-4 rounded-lg border border-line bg-surface p-4 lg:p-6",
        "group-data-[grouped]/app:bg-group max-lg:group-data-[grouped]/app:border-transparent",
        className,
      )}
    >
      {title ? (
        // The title wraps beside its action; where even its longest word has no room there, the action goes below it. A word
        // wider than the card itself (letters at twice their size) breaks.
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* With an id it is a jump target of the section panel: focusable by script, no ring of its own. */}
          <h2 id={id} tabIndex={id ? -1 : undefined} className={cn("min-w-0 grow basis-[min-content] text-title break-words", id && "outline-none")}>
            {title}
          </h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}
