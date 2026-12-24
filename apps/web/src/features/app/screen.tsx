"use client";

import { cn } from "@linkyo/ui";
import { useLocale } from "next-intl";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";
import { usePathname } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";

import { BackLink, Screen as PlainScreen, type ScreenProps } from "./plain-screen";
import { PlainPreviewAside, PreviewAside } from "./preview";
import { PublishButton } from "./publishing/publish-button";
import { PublishPanel } from "./publishing/publish-panel";
import { usePublishing } from "./publishing/publishing-context";
import { TAB_HREF, WORK_HREF } from "./routes";
import { useScrolled } from "./use-scrolled";

export { BackLink, ColumnGroups, Panel, ShellBackContext } from "./plain-screen";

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

/** A dashboard screen: title + actions, a readable column, and (optionally) the live page beside it. */
export function Screen(props: ScreenProps) {
  const chrome = useContext(ShellChromeContext);
  return chrome ? <ShellScreen {...props} chrome={chrome} /> : <PlainScreen {...props} aside={props.preview ? <PlainPreviewAside /> : null} />;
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
            {/* Beside the open section panel the way back is there already (the rail, the panel's name): the title takes the room. */}
            {back ? <BackLink href={back.href} label={back.label} variant="toolbar" className={cn("max-lg:hidden", chrome.panel && "lg:hidden lg:nav-folded:inline-flex")} /> : null}
            <h1
              ref={heading}
              tabIndex={-1}
              // wrap-anywhere: a long unbroken name in a greeting ("Hallo {name}") breaks into the second line
              // instead of being cut at the edge without its ellipsis.
              className="min-w-0 flex-1 text-h2 tracking-tight text-balance wrap-anywhere outline-none max-lg:line-clamp-2 lg:truncate lg:py-1 lg:text-h3"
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
