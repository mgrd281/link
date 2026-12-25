"use client";

import { hasImage } from "@linkyo/blocks/rules";
import { tokens } from "@linkyo/tokens";
import { Avatar, cn, currentIcon, Icon, icons, initialsOf, Spinner, toast } from "@linkyo/ui";
import { type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { haptic } from "@/lib/haptics";
import { useOnTeam } from "@/features/admin/live";
import { useAppMode } from "@/features/app-mode/use-app-mode";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

import type { AddDoor } from "./add-sheet";
import type { AddEntry } from "./add-search";
import { useHasUnsavedDraft } from "./drafts";
import { useOwnerPictureSrc } from "./owner-picture";
import { AddSheet, EditSheet } from "./sheets-lazy";
import { isPaletteKey, isShortcutsKey, isTyping, openDialog } from "./keys";
import { modified, NavRail, SectionPanel, sectionPanelShown, useJumpToHash } from "./nav";
import { PublishButton } from "./publishing/publish-button";
import { handOffFocus, usePublishing } from "./publishing/publishing-context";
import { usePublishBlock } from "./publishing/save-block";
import { LAST_APP_PATH_KEY, markedTab, ORIGIN_TAB_KEY, routeInfo, SETTINGS_HREF, TAB_HREF, TABS, type TabKey } from "./routes";
import { BackLink, ShellBackContext, ShellChromeContext } from "./screen";
import { useSite } from "./site-context";
import { useScrolled } from "./use-scrolled";

/** The four tabs of the phone tab bar (Add sits in the middle; Settings is the avatar in the top bar). */
const NAV: readonly { key: TabKey; icon: LucideIcon }[] = [
  { key: "home", icon: icons.home },
  { key: "page", icon: icons.page },
  { key: "design", icon: icons.design },
  { key: "analytics", icon: icons.analytics },
];

/**
 * Opens the Add sheet at one of its doors (`AddDoor`): "Arbeiten" opens it straight at a project
 * from a link. `index` is where the new block goes. Set by the shell; null outside it (the team area).
 */
export const OpenAddContext = createContext<((entry: AddDoor, index?: number) => void) | null>(null);

/*
 * The ⌘K palette and the "?" list (D-15) come in their own chunk, loaded the first time one opens: the
 * dashboard's first load carries only the key listener (ADR 0008).
 */
const PaletteBody = dynamic(() => import("./command-palette").then((module) => module.DashboardPalette), { ssr: false });
const ShortcutsBody = dynamic(() => import("./command-palette").then((module) => module.ShortcutsSheet), { ssr: false });

/**
 * ⌘K / Ctrl+K opens the palette on every dashboard screen (from a field too, as everywhere) and closes
 * it again; over another open sheet or dialog it does nothing. "?" opens the shortcut list, but not
 * while typing and not over a dialog. `enabled` is false in the iPhone app: no keyboard-only parts there.
 */
function usePaletteKeys(enabled: boolean, palette: boolean, setPalette: (open: boolean) => void, setShortcuts: (open: boolean) => void) {
  const open = useRef(palette);
  useEffect(() => {
    open.current = palette;
  }, [palette]);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (isPaletteKey(event)) {
        if (!open.current && openDialog()) return;
        event.preventDefault();
        setPalette(!open.current);
      } else if (isShortcutsKey(event) && !isTyping(event.target) && !openDialog()) {
        event.preventDefault();
        setShortcuts(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, setPalette, setShortcuts]);
}

/** True from the first time `open` is true on, so a lazy part stays mounted once loaded. */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened || open;
}

/** A tab: as wide as its fifth of the bar, and the icons stay in line where a word below one takes two lines. */
const TAB = "group grid min-w-0 grid-cols-1 content-start justify-items-center gap-1 py-1 text-caption focus-visible:focus-ring";
/** A tab's word, as in the team area: one line at its usual size; twice as large it breaks inside its own tab. */
const TAB_LABEL = "text-center wrap-anywhere hyphens-auto";

/**
 * The phone's tab bar grows with its words at large text: the page's end, the toasts and a focused control stand clear of its real
 * height (`--tabbar-height`, styles/dashboard.css). Unset it is 64 px, as at the usual size; a hidden bar (wide screens) sets none.
 */
const measureTabBar = (tabs: HTMLElement | null) => {
  if (!tabs) return;
  const root = document.documentElement;
  const observer = new ResizeObserver(() => {
    if (tabs.offsetHeight > 0) root.style.setProperty("--tabbar-height", `${tabs.offsetHeight}px`);
    else root.style.removeProperty("--tabbar-height");
  });
  observer.observe(tabs);
  return () => {
    observer.disconnect();
    root.style.removeProperty("--tabbar-height");
  };
};

/** Where the legal notice is edited (its unsaved draft links there). */
const LEGAL_HREF = "/app/settings/legal";
/** The phone bar's save pill where it can be pressed: 44 px around the 32 px one. */
const PILL_TARGET = "group grid h-touch-target min-w-touch-target place-items-center rounded-full focus-visible:focus-ring";

/**
 * Browsers keep about 50 history entries per tab (Chrome, Firefox). From there a new page no longer
 * changes the history's length, so a length that stays the same no longer means "replaced".
 */
const HISTORY_CAP = 50;

export function ProfileAvatar({ size = "md", className }: { size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  const { doc } = useSite();
  const avatar = doc.profile.avatar;
  // A sample picture (a starter's or an example's) is a key, not an address: its file comes from Linkyo's own list.
  const src = useOwnerPictureSrc(hasImage(avatar) ? avatar.src : undefined);
  return <Avatar name={doc.profile.displayName} src={src} size={size} className={className} />;
}

/** "Saving…" shows only once a save has taken this long: local saves finish sooner and never flash. */
const SAVING_SETTLE = 1000;

type ShownSave = "saved" | "saving" | "error" | "tooLarge" | "unsavedLegal" | "unpublished";

/**
 * What the save status says. An unsaved legal notice comes first (it is the only thing that waits
 * for an explicit save), then an error (a page too large to save says so: retrying cannot help),
 * then a save that is taking a while, then saved changes that visitors do not see yet (manual
 * publishing, ADR 0098); otherwise "Saved".
 */
function useShownSave(): ShownSave {
  const { save } = useSite();
  // An unsaved legal notice, a failed save or a page too large to save: the same answer that blocks publishing.
  const block = usePublishBlock();
  const publishing = usePublishing();
  const unpublished = publishing?.manual === true && publishing.unpublished;
  const state = save === "saved" ? "saved" : save === "saving" ? "saving" : "error";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (state !== "saving") return;
    const timer = window.setTimeout(() => setSlow(true), SAVING_SETTLE);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [state]);
  if (block) return block;
  if (state === "saving" && slow) return "saving";
  return unpublished ? "unpublished" : "saved";
}

/**
 * "Saved" / "Saving…" / "Not saved" / "Legal notice not saved", announced politely. The status
 * element always holds the text it shows, so quick saves change nothing and nothing is read out.
 *
 * - `panel` (the section panel's foot): an inline glyph and text that wraps, never truncated.
 * - `compact` (the rail while the panel is folded, 64 px wide): a glyph only when there is something to
 *   see; a lone green tick beside the avatar read as a "verified" badge.
 * - `bar` (the phone's top bar): the same, but as a pill with a short word beside the glyph, because touch
 *   has no tooltip. Under 360 px the word is for screen readers only. What the short word leaves out (which
 *   form is unsaved, why a save fails for good) is read out in full, once, and a press leads to it.
 *
 * Only one of them is visible at any width (phone bar `lg:hidden`, panel `nav-folded:hidden`, rail
 * `hidden nav-folded:contents`), so only one live region speaks.
 *
 * "Gespeichert, nicht veröffentlicht" (manual publishing, ADR 0098) is a button that opens the publish sheet,
 * as the unsaved legal notice is a link to its pane. `quiet`: only the status text, for screen readers, where
 * the phone bar's slot shows the publish button instead (one live region still speaks).
 */
export function SaveStatus({ layout, quiet = false }: { layout: "compact" | "bar" | "panel"; quiet?: boolean }) {
  const t = useTranslations("app.save");
  const shown = useShownSave();
  const publishing = usePublishing();
  const text = t(shown);
  const compact = layout === "compact";
  const failed = shown === "error" || shown === "tooLarge";
  const glyph =
    shown === "saving" ? (
      <Spinner className={compact ? "size-icon-md" : "size-icon-sm"} />
    ) : (
      <Icon
        icon={shown === "saved" ? icons.confirm : failed ? icons.error : shown === "unpublished" ? icons.upload : currentIcon}
        size={compact ? "md" : "sm"}
        className={shown === "saved" ? "text-success-strong" : failed ? "text-danger-strong" : undefined}
      />
    );
  const openSheet = () => {
    if (!publishing?.busy) publishing?.openSheet();
  };

  if (quiet) {
    return (
      <p role="status" className="sr-only">
        {text}
      </p>
    );
  }

  if (layout === "bar" && shown !== "saved") {
    const word = shown === "saving" ? text : t("short.failed");
    // A failure stands on the danger fill: danger text on the grey one is 4.45:1, under AA.
    const pill = (
      <span className={cn("inline-flex h-control-sm items-center gap-1 rounded-full px-2 text-caption font-semibold transition-colors duration-micro", failed ? "bg-danger-subtle text-danger-strong" : "bg-tinted text-tinted-fg group-hover:bg-tinted-hover group-active:bg-tinted-hover")}>
        {glyph}
        <span className="max-xs:sr-only">{word}</span>
        {shown === "tooLarge" || shown === "unsavedLegal" ? <span className="sr-only">{text}</span> : null}
      </span>
    );
    return (
      <p role="status" className="grid h-touch-target place-items-center">
        {shown === "unsavedLegal" ? (
          <Link href={LEGAL_HREF} className={PILL_TARGET}>
            {pill}
          </Link>
        ) : shown === "tooLarge" ? (
          // The word alone does not say what to do about it: a press says the whole sentence.
          <button type="button" onClick={() => toast({ title: text, tone: "danger" })} className={PILL_TARGET}>
            {pill}
          </button>
        ) : (
          pill
        )}
      </p>
    );
  }

  if (layout !== "panel") {
    return (
      // The glyph sits in a 44 px slot, so it lines up with the buttons beside it (or the rail's icons).
      <p role="status" className={shown === "saved" ? "sr-only" : "grid size-touch-target place-items-center"}>
        {shown === "saved" ? (
          text
        ) : shown === "unsavedLegal" ? (
          <Link
            href={LEGAL_HREF}
            className="grid size-touch-target place-items-center rounded-md text-fg transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
          >
            {glyph}
            <span className="sr-only">{text}</span>
          </Link>
        ) : shown === "unpublished" ? (
          <button
            ref={handOffFocus}
            type="button"
            onClick={openSheet}
            className="grid size-touch-target place-items-center rounded-md text-fg transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
          >
            {glyph}
            <span className="sr-only">{text}</span>
          </button>
        ) : (
          <>
            {glyph}
            <span className="sr-only">{text}</span>
          </>
        )}
      </p>
    );
  }

  // The panel is 144 px of text wide: "Impressum nicht gespeichert" wraps to a second line, and the
  // glyph stays with the first.
  const content = (
    <>
      {glyph}
      <span className="min-w-0">{text}</span>
    </>
  );
  return (
    <p role="status" className={cn("flex min-w-0 items-start", failed && "text-danger-strong")}>
      {shown === "unsavedLegal" ? (
        <Link href={LEGAL_HREF} className="flex min-w-0 items-start gap-2 rounded-sm font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring">
          {content}
        </Link>
      ) : shown === "unpublished" ? (
        <button
          ref={handOffFocus}
          type="button"
          onClick={openSheet}
          className="flex min-w-0 items-start gap-2 rounded-sm text-start font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring"
        >
          {content}
        </button>
      ) : (
        <span className="flex min-w-0 items-start gap-2">{content}</span>
      )}
    </p>
  );
}

/**
 * The phone top bar's one slot beside search and "View my page" (ADR 0098), 44 px high. A save error or an unsaved
 * legal notice comes first: the save status, a pill with a short word (nothing can be published then). Otherwise,
 * while manual publishing has saved changes that visitors do not see, the publish button, with the save status
 * reduced to its words for screen readers. Otherwise the save status.
 */
function BarSlot() {
  const blocked = usePublishBlock() !== null;
  const publishing = usePublishing();
  if (blocked || !publishing?.manual || !publishing.unpublished) return <SaveStatus layout="bar" />;
  return (
    <>
      <PublishButton placement="bar" />
      <SaveStatus layout="bar" quiet />
    </>
  );
}

/**
 * Whether the screen's large title (the `h1` in `#main`) has scrolled up under the phone top bar.
 * The bar then shows the screen's name, as an iOS navigation bar does. A new observer is made for
 * each route, because each screen renders its own heading.
 */
function useTitleScrolledAway(pathname: string) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const heading = document.querySelector("#main h1");
    if (!heading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Only "above the bar" counts: a heading below the fold is not intersecting either. On a busy page one call can
        // carry several entries, oldest first: the last one is where the heading is now.
        for (const entry of entries) setAway(!entry.isIntersecting && entry.boundingClientRect.top < tokens.spacing["16"]);
      },
      // The top bar is h-16: the heading counts as gone once it is fully under the bar.
      { rootMargin: `-${tokens.spacing["16"]}px 0% 0% 0%` },
    );
    observer.observe(heading);
    return () => observer.disconnect();
  }, [pathname]);
  return away;
}

/*
 * Whether the last move came from the browser's history (Back, Forward, Safari's edge swipe) rather
 * than from a tap in the app. Any click starts a new move; a popstate marks one from history.
 */
let lastMoveWasPop = false;

function subscribeHistory(onChange: () => void) {
  const onPop = () => {
    lastMoveWasPop = true;
    onChange();
  };
  const onPress = () => {
    if (!lastMoveWasPop) return;
    lastMoveWasPop = false;
    onChange();
  };
  window.addEventListener("popstate", onPop);
  document.addEventListener("click", onPress, true);
  return () => {
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("click", onPress, true);
  };
}

/*
 * The router renders the restored screen inside its own popstate listener, which is added at start-up
 * and so runs before ours (React finishes popstate updates at once). A render during that event is
 * therefore a history move too.
 */
const readLastMove = () =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way to see the event being dispatched; React checks popstate the same way
  lastMoveWasPop || window.event?.type === "popstate";

function readOriginTab(): TabKey {
  try {
    const stored = window.sessionStorage.getItem(ORIGIN_TAB_KEY);
    return TABS.find((tab) => tab === stored) ?? "home";
  } catch {
    return "home";
  }
}

function remember(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Storage is blocked (private mode, settings): the app works the same, it only forgets.
  }
}

/**
 * The dashboard frame, one structure on every width.
 *
 * - Wide screens (ADR 0063): an icon rail (the symbol, Add, the places, Team area and Settings, then
 *   View my page and the fold toggle) and the section panel with the current place's parts and the
 *   save status. Rail + panel are the former 248 px sidebar; folded, only the 64 px rail stays.
 * - Phones: an iOS-style top bar (avatar → Settings, or "‹ back" on pushed screens; the screen's name
 *   once its title scrolls away; save state; the page) and a bottom tab bar with a labelled Add in
 *   the middle, within thumb reach.
 *
 * `data-grouped` and `group/app` mark the grouped look: a tinted ground with white groups, as in iOS
 * Settings. The team area has no such marker, so the screens it shares keep their outlined cards.
 *
 * Inside Linkyo's iPhone app the rail, the top bar and the tab bar are hidden (`data-app-hide`, app
 * mode in styles/base.css): the app draws its own bars and navigation.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations("app");
  const pathname = usePathname();
  const router = useRouter();
  const { doc, account, setAddOpen, addOpen, edit } = useSite();
  // Linkyo team members also see the way into the team area.
  const onTeam = useOnTeam(account.email);
  const info = routeInfo(pathname);
  // Wide screens: the section panel only where the place has four or more parts (or panes).
  const panel = sectionPanelShown(info.section);
  // Settings, its panes and Invite are pushed over a tab (phones): they belong to no tab, so none is marked.
  const pushedScreen = info.tab === null;
  const titleAway = useTitleScrolledAway(pathname);
  const scrolled = useScrolled();
  const lastMoveWasHistory = useSyncExternalStore(subscribeHistory, readLastMove, () => false);

  // Bookkeeping for a new path, done while rendering so the new screen sees it on its first render:
  // whether the user has moved inside the app (pushed panes animate only then) and how.
  const [route, setRoute] = useState({ path: pathname, navigated: false, pop: false, fromNav: false });
  // The place just tapped shows as selected at once, before its screen has loaded.
  const [pending, setPending] = useState<string | null>(null);
  // The tab Settings was opened from: "‹ back" leads there and names it (the bar does not mark it).
  const [origin, setOrigin] = useState<TabKey>(readOriginTab);
  if (route.path !== pathname) {
    // A move to the route just tapped in the chrome (rail, panel, tab bar) is a nav move: its item
    // stays where it is with focus, so the new screen does not slide in or take focus. Read before
    // `pending` is cleared.
    setRoute({ path: pathname, navigated: true, pop: lastMoveWasHistory, fromNav: pending === pathname });
    setPending(null);
  }
  if (info.tab && info.tab !== origin) setOrigin(info.tab);

  useEffect(() => remember(LAST_APP_PATH_KEY, pathname), [pathname]);
  // A part of a screen named in the address (#…) is jumped to, panel or not.
  useJumpToHash(pathname);

  // The door the Add sheet was opened at. Every other way in (the rail, the tab bar, a row's "Add
  // below") opens the whole sheet: the door is forgotten once the sheet has closed (the sheet keeps
  // showing it while it slides away).
  const [addEntry, setAddEntry] = useState<AddDoor>("all");
  if (!addOpen && addEntry !== "all") setAddEntry("all");
  const openAdd = useCallback(
    (entry: AddDoor, index?: number) => {
      setAddEntry(entry);
      setAddOpen(true, index);
    },
    [setAddOpen],
  );
  useEffect(() => remember(ORIGIN_TAB_KEY, origin), [origin]);

  // The ⌘K palette and the "?" shortcut list. Not in the iPhone app: it draws its own navigation and
  // search, and a phone has no keyboard for them (ADR 0087).
  const app = useAppMode();
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  usePaletteKeys(!app, palette, setPalette, setShortcuts);
  const paletteLoaded = useOpenedOnce(palette);
  const shortcutsLoaded = useOpenedOnce(shortcuts);
  const addFromPalette = useCallback((entry: AddEntry) => openAdd({ pick: entry }), [openAdd]);
  const showShortcuts = useCallback(() => setShortcuts(true), [setShortcuts]);

  // A route change closes the Add and edit sheets (Back, the edge swipe, any link): a sheet never
  // stays open over another screen. Sheets that belong to a screen leave with it.
  const shownPath = useRef(pathname);
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    setAddOpen(false);
    edit(null);
  }, [pathname, setAddOpen, edit]);

  // The paths visited in this tab, in step with the browser's history, so "‹ back" can go back
  // through history (Safari's swipe and Back then agree) when the parent is the previous page.
  // `index` is the entry shown: after a Back the entries ahead stay (Forward) until a new page drops
  // them. How the history's length changed tells a new page (the entries ahead go, one is added) from
  // a replaced one (a redirect: the length stays). When a move fits neither, only this page is known
  // and "‹ back" opens its link until the paths are known again: a wrong step back is worse.
  const visited = useRef({ paths: [] as string[], index: -1, length: 0 });
  useEffect(() => {
    const model = visited.current;
    const { paths } = model;
    const length = window.history.length;
    const ahead = paths.length - 1 - model.index;
    const restart = () => {
      paths.splice(0, Infinity, pathname);
      model.index = 0;
    };
    if (paths.length === 0) {
      restart();
    } else if (route.pop) {
      // One step, back first: if both neighbours match, a wrong guess then only costs a link.
      if (paths[model.index - 1] === pathname) model.index -= 1;
      else if (paths[model.index + 1] === pathname) model.index += 1;
      else restart();
    } else if (length === model.length - ahead + 1) {
      // A new page. With one entry ahead this is also what a replace looks like; in the app only
      // old Settings links are replaced, and they never follow a Back.
      paths.splice(model.index + 1, Infinity, pathname);
      model.index += 1;
    } else if (length === model.length && length < HISTORY_CAP) {
      paths[model.index] = pathname;
    } else {
      restart();
    }
    model.length = length;
    const extra = paths.length - HISTORY_CAP;
    if (extra > 0) {
      paths.splice(0, extra);
      model.index -= extra;
    }
  }, [pathname, route.pop]);
  const goBack = useCallback(
    (target: string) => {
      const { paths, index } = visited.current;
      if (index < 1 || paths[index - 1] !== target) return false;
      router.back();
      return true;
    },
    [router],
  );

  // Each tab keeps its scroll position while you visit another tab and come back with the tab bar.
  const scrollMemory = useRef(new Map<string, number>());
  const restoreFor = useRef<string | null>(null);
  const leave = useCallback(
    (to: string | null) => {
      scrollMemory.current.set(pathname, window.scrollY);
      restoreFor.current = to;
    },
    [pathname],
  );
  useLayoutEffect(() => {
    const target = restoreFor.current;
    restoreFor.current = null;
    const saved = scrollMemory.current.get(pathname);
    if (target === pathname) window.scrollTo({ top: saved ?? 0, behavior: "instant" });
    else if (route.pop && saved !== undefined) window.scrollTo({ top: saved, behavior: "instant" });
    // A position is used once: the user scrolls on from there, and only the next tap away saves it
    // again. Otherwise a later Back would jump to where the screen was before that.
    scrollMemory.current.delete(pathname);
  }, [pathname, route.pop]);

  // A move that removed the focused element (the avatar, "‹ back", a pane's toolbar) would leave focus
  // on the page itself: the new screen's title takes it instead. Screens run their effects first, so a
  // pushed pane has already focused its own title, and a tab or sidebar row that stays keeps focus.
  useEffect(() => {
    if (!route.navigated) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    document.querySelector<HTMLElement>("#main h1")?.focus({ preventScroll: true });
  }, [pathname, route.navigated]);

  // Unsaved edits (the legal notice) live outside their screen, so closing or reloading the tab asks
  // first wherever the user is, not only on the screen they were typed on.
  const unsaved = useHasUnsavedDraft(account.id);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const chrome = useMemo(
    () => ({ navigated: route.navigated, pop: route.pop, fromNav: route.fromNav, panel: sectionPanelShown(routeInfo(pathname).section) }),
    [route.navigated, route.pop, route.fromNav, pathname],
  );

  const photo = hasImage(doc.profile.avatar);
  const initials = initialsOf(doc.profile.displayName);
  // Without a photo the avatar shows the initials, so its name contains them too: a voice control user
  // can say what they see (WCAG 2.5.3). A name without letters shows a person glyph and no initials.
  const avatarName = !photo && initials ? t("settingsButtonInitials", { initials }) : t("settingsButton");
  const pendingTab = NAV.find((item) => TAB_HREF[item.key] === pending)?.key;
  // A pushed screen (Settings, Invite) marks no tab: it belongs to none (`markedTab`).
  const selectedTab = markedTab(pathname, pendingTab);
  const backTarget = info.parent === "origin" ? { href: TAB_HREF[origin], label: t(`nav.${origin}`) } : info.parent ? { href: info.parent, label: t("nav.settings") } : null;
  // "page" on the tab's own screen; "true" on another view of it (Arbeiten under Page).
  const tabCurrent = (key: TabKey): "page" | "true" | undefined => (info.tab !== key ? undefined : pathname === TAB_HREF[key] ? "page" : "true");

  return (
    <ShellChromeContext.Provider value={chrome}>
      <ShellBackContext.Provider value={goBack}>
        <OpenAddContext.Provider value={openAdd}>
        {/* data-console="frame": the dashboard and everything it opens (sheets, menus, toasts) are black and grey (ADR 0062). */}
        <div data-grouped data-console="frame" className="group/app flex min-h-dvh bg-canvas-muted text-fg">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:layer-toast focus:rounded-sm focus:bg-surface-elevated focus:px-3 focus:py-2 focus:focus-ring"
          >
            {t("skip")}
          </a>

          {/* Wide screens: the rail and, where the place has one, the section panel. A plain box, not an
              <aside>: it holds the main navigation, which is named. The panel's width is CSS only
              (nav-folded:), set before paint, so the frame never shifts. data-panel="none" marks a
              place without it (toasts then centre beside the rail alone). */}
          <div data-nav data-panel={panel ? undefined : "none"} data-app-hide className="sticky top-0 hidden h-dvh shrink-0 lg:flex">
            <NavRail pathname={pathname} pending={pending} onNavigate={setPending} onTeam={onTeam} status={<SaveStatus layout="compact" />} panel={panel} onSearch={app ? undefined : () => setPalette(true)} />
            {panel ? <SectionPanel pathname={pathname} pending={pending} onNavigate={setPending} status={<SaveStatus layout="panel" />} /> : null}
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            {/* Phones: one row like an iOS navigation bar, on the solid ground; its hairline shows only
                once content scrolls under it. The side columns share the width equally, so the name
                stays centred, but never shrink below their content: a long back label stays whole and
                the title truncates instead. Safe areas are physical (pl/pr): they do not mirror in Arabic. */}
            <header
              data-scrolled={scrolled ? "" : undefined}
              data-app-hide
              className="layer-sticky sticky top-0 grid h-16 grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center border-b border-transparent bg-canvas-muted pr-[max(var(--spacing-2),env(safe-area-inset-right))] pl-[max(var(--spacing-2),env(safe-area-inset-left))] transition-colors duration-micro data-[scrolled]:border-line short:static lg:hidden"
            >
              {backTarget ? (
                // Keyed: from one pushed screen to the next it is another link, so the focus goes to the new title
                // (see above) instead of staying on a link that now leads somewhere else.
                <BackLink key={backTarget.href} href={backTarget.href} label={backTarget.label} className="justify-self-start" />
              ) : (
                <Link
                  href={SETTINGS_HREF}
                  aria-label={avatarName}
                  onClick={(event) => {
                    if (!modified(event)) leave(null);
                  }}
                  className="grid size-touch-target place-items-center justify-self-start rounded-full transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
                >
                  <ProfileAvatar size="sm" />
                </Link>
              )}
              {/* The h1 already names the screen for screen readers; this copy is only for the eyes. */}
              <p aria-hidden className={cn("min-w-0 truncate text-center text-body font-semibold transition-opacity duration-micro", titleAway ? "opacity-100" : "opacity-0")}>
                {t(info.title)}
              </p>
              <div className="flex items-center justify-self-end">
                {/* Phones have no ⌘K: the palette opens from here. */}
                {app ? null : (
                  <button
                    type="button"
                    aria-label={t("palette.open")}
                    aria-haspopup="dialog"
                    onClick={() => setPalette(true)}
                    className="grid size-touch-target place-items-center rounded-md transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
                  >
                    <Icon icon={icons.search} size="md" />
                  </button>
                )}
                <BarSlot />
                <Link
                  href="/app/preview"
                  aria-label={t("viewPage")}
                  className="grid size-touch-target place-items-center rounded-md transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
                >
                  <Icon icon={icons.preview} size="md" />
                </Link>
              </div>
            </header>
            <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-[calc(var(--tabbar-height,var(--spacing-16))+var(--spacing-8)+env(safe-area-inset-bottom))] outline-none lg:pb-0">
              {children}
            </main>
          </div>

          <nav
            data-tabbar
            data-app-hide
            aria-label={t("nav.label")}
            className="layer-sticky fixed inset-x-0 bottom-0 border-t border-line bg-surface pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] lg:hidden"
          >
            <ul ref={measureTabBar} className="mx-auto grid min-h-16 max-w-prose grid-cols-5 pt-0.5">
              {NAV.slice(0, 2).map((item) => (
                <TabLink
                  key={item.key}
                  item={item}
                  label={t(`nav.${item.key}`)}
                  current={tabCurrent(item.key)}
                  origin={pushedScreen && origin === item.key}
                  pending={pendingTab === item.key}
                  selected={selectedTab === item.key}
                  onLeave={(href) => {
                    setPending(href);
                    leave(href);
                  }}
                />
              ))}
              {/* Add is a tab like the others: flat in the bar and labelled, so its meaning is plain. The
                  teal pill marks it as the main action without lifting it out of the bar. */}
              <li className="grid min-w-0 grid-cols-1">
                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    setAddOpen(true);
                  }}
                  className={cn(TAB, "text-link")}
                >
                  <span className="grid h-control-sm w-12 max-w-full place-items-center rounded-full bg-primary text-primary-fg transition-[background-color,scale] duration-spring ease-spring group-hover:bg-primary-hover group-active:scale-pressed group-active:duration-micro motion-reduce:group-active:scale-none">
                    <Icon icon={icons.add} size="md" />
                  </span>
                  {/* The longest word: on the smallest phones it takes a hair of the room beside its tab, and stays on one line. */}
                  <span className={cn(TAB_LABEL, "-mx-0.5")}>{t("nav.add")}</span>
                </button>
              </li>
              {NAV.slice(2, 4).map((item) => (
                <TabLink
                  key={item.key}
                  item={item}
                  label={t(`nav.${item.key}`)}
                  current={tabCurrent(item.key)}
                  origin={pushedScreen && origin === item.key}
                  pending={pendingTab === item.key}
                  selected={selectedTab === item.key}
                  onLeave={(href) => {
                    setPending(href);
                    leave(href);
                  }}
                />
              ))}
            </ul>
          </nav>

          <AddSheet entry={addEntry} />
          <EditSheet />
          {!app && paletteLoaded ? <PaletteBody open={palette} onOpenChange={setPalette} onAdd={addFromPalette} onShortcuts={showShortcuts} /> : null}
          {!app && shortcutsLoaded ? <ShortcutsBody open={shortcuts} onOpenChange={setShortcuts} /> : null}
        </div>
        </OpenAddContext.Provider>
      </ShellBackContext.Provider>
    </ShellChromeContext.Provider>
  );
}

/**
 * A tab. As on iOS, the chosen tab has no pill behind it: its tint, a stronger icon stroke and a
 * semibold label mark it. Under a pushed screen (Settings, its panes, Invite) no tab is marked: the
 * tab it was opened from only carries `data-origin` (where "‹ back" leads), so the bar never claims
 * Settings is "Stats". Tapping the current tab again scrolls its screen back to the top; on another
 * view of the tab (Arbeiten) it opens the tab's own screen.
 */
function TabLink({
  item,
  label,
  current,
  origin,
  pending,
  selected,
  onLeave,
}: {
  item: { key: TabKey; icon: LucideIcon };
  label: string;
  current: "page" | "true" | undefined;
  origin: boolean;
  pending: boolean;
  selected: boolean;
  onLeave: (href: string) => void;
}) {
  const href = TAB_HREF[item.key];
  return (
    <li className="grid min-w-0 grid-cols-1">
      <Link
        href={href}
        // Each tab restores its own scroll position (see AppShell).
        scroll={false}
        aria-current={current}
        data-origin={origin ? "" : undefined}
        data-pending={pending ? "" : undefined}
        data-selected={selected ? "" : undefined}
        onClick={(event) => {
          if (modified(event)) return;
          if (current === "page") {
            event.preventDefault();
            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
            return;
          }
          haptic();
          onLeave(href);
        }}
        className={cn(TAB, "font-medium text-fg-secondary transition-colors duration-micro data-[selected]:font-semibold data-[selected]:text-link")}
      >
        {/* A press dips the icon like a native tab: in fast, back out on the spring. */}
        <span className="grid h-control-sm w-12 max-w-full place-items-center transition-[scale] duration-spring ease-spring group-active:scale-pressed group-active:duration-micro motion-reduce:group-active:scale-none">
          {/* The strong stroke (icon.stroke-strong) once chosen: the choice never rests on colour alone (WCAG 1.4.1). */}
          <Icon icon={item.icon} size="lg" strong={selected} />
        </span>
        <span className={TAB_LABEL}>{label}</span>
      </Link>
    </li>
  );
}
